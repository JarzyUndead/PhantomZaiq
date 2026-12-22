using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("Установщик PhantomZaiq")]
[assembly: AssemblyProduct("PhantomZaiq")]
[assembly: AssemblyCompany("JarzyUndead (fork of Zaiq by Andrey Morozov / andmz)")]
[assembly: AssemblyCopyright("© 2026 Andrey Morozov (andmz) · форк PhantomZaiq © 2026 JarzyUndead")]

internal static class Setup
{
    internal static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
    internal static readonly string ProgramFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    internal static readonly string[] Manifest = Text("files").Split(new[] {'\n','\r'}, StringSplitOptions.RemoveEmptyEntries);
    internal static readonly int SizeMiB = Int32.Parse(Manifest[0]);
    internal const string App = "PhantomZaiq.exe";
    internal const string Uninstaller = "Uninstall PhantomZaiq.exe";

    internal static Stream Resource(string name)
    {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }

    internal static string Text(string name)
    {
        using (var reader = new StreamReader(Resource(name), Encoding.UTF8)) return reader.ReadToEnd();
    }

    // The existing 32-bit NSIS registration is in the 32-bit registry view.
    static string DefaultLocation()
    {
        using (var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry32))
        using (var key = machine.OpenSubKey(@"Software\PhantomZaiq"))
        {
            string value = key == null ? null : key.GetValue("Install_Dir") as string;
            if (!String.IsNullOrWhiteSpace(value)) return value;
        }
        return Path.Combine(ProgramFiles, "PhantomZaiq");
    }

    internal static string Destination(string input)
    {
        string raw = input.Trim().TrimEnd('\\');
        if (raw.Length < 4 || raw.Length > 180 || !Char.IsLetter(raw[0]) || raw[1] != ':' || raw[2] != '\\'
            || raw.IndexOfAny(new[] {'/','"','*','?','|','<','>',':'}, 2) >= 0
            || raw.Split('\\').Any(part => part.Length == 0 || part.EndsWith(".") || part.EndsWith(" ")))
            throw new IOException("Укажите полный путь к папке на локальном диске (до 180 символов).");
        var target = new DirectoryInfo(raw);
        var disk = new DriveInfo(target.Root.FullName);
        if (target.Parent == null || disk.DriveType != DriveType.Fixed || File.Exists(target.FullName))
            throw new IOException("Выберите отдельную папку на локальном диске.");
        for (var dir = target; dir != null; dir = dir.Parent)
            if (dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Выберите папку без символических ссылок.");
        if (File.Exists(Path.Combine(target.FullName, @"resources\portable.flag")))
            throw new IOException("Здесь находится Portable. Выберите другую папку.");
        if (target.Exists && target.EnumerateFileSystemInfos().Any()
            && !File.Exists(Path.Combine(target.FullName, App))
            && !File.Exists(Path.Combine(target.FullName, @"resources\core\settings.json")))
            throw new IOException("В папке уже есть файлы. Выберите пустую папку или папку PhantomZaiq.");
        if (target.Exists) CheckLinks(target);
        long temporaryBytes;
        using (var worker = Resource("worker")) temporaryBytes = worker == null ? 0 : worker.Length;
        var system = new DriveInfo(Path.GetPathRoot(ProgramFiles));
        if (system.AvailableFreeSpace < temporaryBytes)
            throw new IOException("Недостаточно места на системном диске для временной распаковки.");
        if (disk.AvailableFreeSpace < SizeMiB * 1048576L +
            (disk.Name.Equals(system.Name, StringComparison.OrdinalIgnoreCase) ? temporaryBytes : 0))
            throw new IOException("Недостаточно места для установки и временной распаковки.");
        return target.FullName;
    }

    static void CheckLinks(DirectoryInfo dir)
    {
        foreach (var item in dir.EnumerateFileSystemInfos())
        {
            if ((item.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("В папке приложения обнаружена ссылка. Выберите другую папку.");
            if (item is DirectoryInfo) CheckLinks((DirectoryInfo)item);
        }
    }

    static void CheckFile(string file, string expected)
    {
        using (var hash = SHA256.Create())
        using (var stream = File.OpenRead(file))
        {
            var actual = BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "");
            if (!actual.Equals(expected, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Не совпала контрольная сумма: " + Path.GetFileName(file));
        }
    }

    internal static void Verify(string folder)
    {
        // Only immutable files from stage/app. Existing settings and lists are intentionally different.
        foreach (var line in Manifest.Skip(2))
            CheckFile(Path.Combine(folder, line.Substring(66)), line.Substring(0, 64));
        if (!File.Exists(Path.Combine(folder, Uninstaller)))
            throw new IOException("Не удалось создать программу удаления.");
    }

    internal static void Install(string folder, bool desktop, bool start, Action<int> progress)
    {
        // Use the administrator-protected Program Files directory for the elevated worker.
        string work = Path.Combine(ProgramFiles, "PhantomZaiq.Setup." + Guid.NewGuid().ToString("N"));
        string worker = Path.Combine(work, "install.exe");
        progress(1);
        Directory.CreateDirectory(work);
        try
        {
            using (var from = Resource("worker"))
            using (var to = new FileStream(worker, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                from.CopyTo(to);
            CheckFile(worker, Manifest[1]);
            // NSIS requires unquoted /D as the final argument, including any spaces.
            var info = new ProcessStartInfo(worker, "/S /D=" + folder) {
                WorkingDirectory = work, UseShellExecute = false, CreateNoWindow = true
            };
            info.EnvironmentVariables["PZ_SETUP_DESKTOP"] = desktop ? "1" : "0";
            info.EnvironmentVariables["PZ_SETUP_START"] = start ? "1" : "0";
            info.EnvironmentVariables["PZ_SETUP_FOLDER"] = folder;
            progress(2);
            using (var process = Process.Start(info))
            {
                process.WaitForExit();
                switch (process.ExitCode)
                {
                    case 0: break;
                    case 11: throw new IOException("Файлы заняты. Закройте PhantomZaiq через меню в трее и повторите попытку.");
                    case 12: throw new IOException("Путь к папке недоступен. Выберите другой путь.");
                    case 13: throw new IOException("Не удалось зарегистрировать приложение в Windows.");
                    case 14: throw new IOException("Не удалось записать программу удаления. Проверьте права на папку.");
                    default: throw new IOException("Ошибка установки (" + process.ExitCode + "). Проверьте права на папку и свободное место.");
                }
            }
            progress(3);
            Verify(folder);
        }
        finally
        {
            try { File.Delete(worker); Directory.Delete(work); }
            catch (IOException) { /* Scanner may still hold the temporary file open. */ }
            catch (UnauthorizedAccessException) { }
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = args.Contains("/S", StringComparer.OrdinalIgnoreCase);
        try
        {
            bool acquired;
            using (var mutex = new Mutex(true, @"Local\PhantomZaiq.Setup", out acquired))
            {
                if (!acquired) throw new IOException("Установщик PhantomZaiq уже запущен.");
                int index = Array.FindIndex(args, a => a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase));
                string path = index < 0 ? DefaultLocation() : String.Join(" ", args.Skip(index)).Substring(3);
                if (silent)
                {
                    Install(Destination(path), false, false, delegate {});
                    return 0;
                }
                return new Wizard(path).Run();
            }
        }
        catch (Exception ex)
        {
            if (!silent) System.Windows.MessageBox.Show(ex.GetBaseException().Message, "Установка PhantomZaiq",
                System.Windows.MessageBoxButton.OK, System.Windows.MessageBoxImage.Error);
            return 2;
        }
    }
}
