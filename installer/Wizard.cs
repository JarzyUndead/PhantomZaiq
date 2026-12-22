using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

internal sealed class Wizard
{
    internal readonly Viewbox View;
    readonly Window window;
    readonly TextBox folder;
    readonly CheckBox consent;
    readonly TextBlock problem;
    string installed;
    bool busy;

    internal T Get<T>(string name) where T : class { return (T)View.FindName(name); }
    Button Button(string name) { return Get<Button>(name); }
    TextBlock Text(string name) { return Get<TextBlock>(name); }
    static BitmapImage Image(string name)
    {
        using (var stream = Setup.Resource(name))
        {
            var image = new BitmapImage();
            image.BeginInit();
            image.CacheOption = BitmapCacheOption.OnLoad;
            image.StreamSource = stream;
            image.EndInit();
            image.Freeze();
            return image;
        }
    }

    internal Wizard(string path)
    {
        using (var stream = Setup.Resource("view")) View = (Viewbox)XamlReader.Load(stream);
        Get<ImageBrush>("Artwork").ImageSource = Image("art");
        var area = SystemParameters.WorkArea;
        double scale = Math.Min(1, Math.Min((area.Width - 16) / 856, (area.Height - 16) / 540));
        window = new Window {
            Title = "Установка PhantomZaiq", Icon = Image("icon"), Width = 856*scale, Height = 540*scale,
            WindowStyle = WindowStyle.None, ResizeMode = ResizeMode.CanMinimize, AllowsTransparency = true,
            Background = Brushes.Transparent, WindowStartupLocation = WindowStartupLocation.CenterScreen, Content = View
        };
        folder = Get<TextBox>("Folder");
        consent = Get<CheckBox>("Consent");
        problem = Text("Problem");
        Text("Version").Text = "v" + Setup.Version;
        Text("Space").Text = "Требуется " + Setup.SizeMiB + " МБ";
        Get<TextBox>("LicenseText").Text = Setup.Text("license");
        folder.Text = path;
        folder.TextChanged += (s,e) => problem.Text = "";
        folder.LostKeyboardFocus += (s,e) => Describe();
        consent.Checked += (s,e) => problem.Text = "";
        Describe();
        Get<Border>("Drag").MouseLeftButtonDown += (s,e) => window.DragMove();
        Get<Grid>("Brand").MouseLeftButtonDown += (s,e) => window.DragMove();
        Button("Close").Click += (s,e) => window.Close();
        Button("Minimize").Click += (s,e) => window.WindowState = WindowState.Minimized;
        Button("Author").Click += (s,e) => {
            try { Process.Start("https://github.com/JarzyUndead"); }
            catch { MessageBox.Show(window, "https://github.com/JarzyUndead", "Разработчик форка"); }
        };
        window.Closing += (s,e) => e.Cancel = busy;
        window.PreviewKeyDown += (s,e) => {
            if (e.Key != Key.Escape || busy) return;
            if (Get<Grid>("License").Visibility == Visibility.Visible) ReturnToOptions(false);
            else window.Close();
            e.Handled = true;
        };
        Button("Terms").Click += (s,e) => {
            Switch("License");
            Get<TextBox>("LicenseText").Focus();
        };
        Button("Back").Click += (s,e) => ReturnToOptions(false);
        Button("Accept").Click += (s,e) => ReturnToOptions(true);
        Button("Browse").Click += (s,e) => Browse();
        Button("Install").Click += async (s,e) => await Install();
        Button("Finish").Click += (s,e) => window.Close();
        Button("Launch").Click += (s,e) => {
            try
            {
                Process.Start(new ProcessStartInfo(Path.Combine(installed, Setup.App)) {
                    WorkingDirectory = installed, UseShellExecute = false
                });
                window.Close();
            }
            catch (Exception ex) { Text("Summary").Text = "Не удалось запустить приложение. " + ex.Message; }
        };
    }

    void Describe()
    {
        bool update = folder.Text.Length >= 4 && folder.Text[1] == ':' && folder.Text[2] == '\\'
            && folder.Text.IndexOfAny(Path.GetInvalidPathChars()) < 0
            && File.Exists(Path.Combine(folder.Text, Setup.App));
        Text("Heading").Text = update ? "Обновление" : "Установка";
        Text("ActionText").Text = update ? "Обновить" : "Установить";
        Text("Subtitle").Text = update
            ? "PhantomZaiq уже есть в этой папке. Ваши настройки, списки и профили сохранятся."
            : "В комплекте — сетевой движок, Telegram-прокси и инструменты для управления роутером.";
    }

    void Browse()
    {
        using (var picker = new Forms.FolderBrowserDialog())
        {
            picker.Description = "Выберите папку для установки PhantomZaiq";
            if (Directory.Exists(folder.Text)) picker.SelectedPath = folder.Text;
            if (picker.ShowDialog() != Forms.DialogResult.OK) return;
            string picked = picker.SelectedPath;
            if (!String.Equals(Path.GetFileName(picked), "PhantomZaiq", StringComparison.OrdinalIgnoreCase)
                && !File.Exists(Path.Combine(picked, Setup.App))) picked = Path.Combine(picked, "PhantomZaiq");
            folder.Text = picked;
            Describe();
        }
    }

    void ReturnToOptions(bool accepted)
    {
        if (accepted) consent.IsChecked = true;
        Switch("Options");
        Button(accepted ? "Install" : "Terms").Focus();
    }

    internal void Switch(string page, bool animate = true)
    {
        busy = page == "Installing";
        Button("Close").IsEnabled = !busy;
        Button("Author").IsEnabled = !busy;
        foreach (var name in new[] {"Options", "License", "Installing", "Done"})
            Get<FrameworkElement>(name).Visibility = name == page ? Visibility.Visible : Visibility.Collapsed;
        var spinner = Get<FrameworkElement>("Spinner").RenderTransform;
        var rotate = busy && animate && SystemParameters.ClientAreaAnimation ?
            new DoubleAnimation(0, 360, TimeSpan.FromSeconds(1.2)) {RepeatBehavior = RepeatBehavior.Forever} : null;
        spinner.BeginAnimation(RotateTransform.AngleProperty, rotate);
        if (animate && SystemParameters.ClientAreaAnimation)
            Get<FrameworkElement>(page).BeginAnimation(UIElement.OpacityProperty,
                new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(180)) {FillBehavior = FillBehavior.Stop});
    }

    internal void Phase(int phase)
    {
        Text("Phase").Text = new[] {"Подготовка пакета", "Распаковка и настройка компонентов", "Проверка целостности файлов"}[phase - 1];
        Text("Target").Text = folder.Text;
        var track = new SolidColorBrush(Color.FromRgb(54, 51, 74));
        for (int i = 2; i <= 3; i++)
            Get<Border>("Segment" + i).Background = phase >= i ? (Brush)View.Resources["Primary"] : track;
    }

    internal string Summary {
        set { Text("Summary").Text = "PhantomZaiq " + Setup.Version + " установлен.\n" + value; }
    }

    async Task Install()
    {
        if (busy) return;
        if (consent.IsChecked != true)
        {
            problem.Text = "Чтобы продолжить, примите условия лицензии.";
            consent.Focus();
            return;
        }
        string path = folder.Text;
        bool desktop = Get<CheckBox>("Desktop").IsChecked == true;
        bool start = Get<CheckBox>("StartMenu").IsChecked == true;
        try
        {
            Phase(1);
            Switch("Installing");
            installed = await Task.Run(() => {
                string dest = Setup.Destination(path);
                Setup.Install(dest, desktop, start, step => window.Dispatcher.Invoke(() => Phase(step)));
                return dest;
            });
            Summary = "Запустите приложение от имени администратора.";
            Switch("Done");
            Button("Launch").Focus();
        }
        catch (Exception ex)
        {
            Switch("Options");
            problem.Text = ex.GetBaseException().Message;
            problem.ToolTip = problem.Text;
            Button("Install").Focus();
        }
    }

    internal int Run()
    {
        window.ShowDialog();
        return installed == null ? 1 : 0;
    }
}
