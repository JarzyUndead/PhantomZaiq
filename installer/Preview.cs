// Separate non-elevated test entry point, excluded from the shipping executable.
using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Media;

internal static class Preview
{
    static void Check(bool ok, string detail)
    {
        if (!ok) throw new Exception(detail);
    }

    static void Render(Wizard wizard, string name, int dpi = 96)
    {
        var view = wizard.View;
        var size = new Size(856,540);
        view.Measure(size);
        view.Arrange(new Rect(size));
        view.UpdateLayout();
        var bitmap = new RenderTargetBitmap(856*dpi/96,540*dpi/96,dpi,dpi,PixelFormats.Pbgra32);
        bitmap.Render(view);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using (var file = File.Create(name + ".png")) encoder.Save(file);
    }

    static void Click(Wizard wizard, string name)
    {
        wizard.Get<Button>(name).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }

    [STAThread]
    static int Main()
    {
        try
        {
            string path = Path.Combine(Path.GetTempPath(), "PhantomZaiq-Wizard-" + Guid.NewGuid().ToString("N"));
            Check(Setup.Destination(path) == path, "valid folder");
            foreach (var invalid in new[] {"", ".", "C:\\", "C:\\..\\", @"\\host\share", "C:\\file:stream", "C:\\a\"b"})
            {
                try { Setup.Destination(invalid); throw new Exception("Path accepted: " + invalid); }
                catch (IOException) {}
            }
            Directory.CreateDirectory(Path.Combine(path,"resources"));
            try
            {
                try { Setup.Destination(path); throw new Exception("Unrelated directory accepted"); }
                catch (IOException) {}
                File.WriteAllText(Path.Combine(path,Setup.App), "test");
                Check(Setup.Destination(path) == path, "upgrade");
                File.WriteAllText(Path.Combine(path,"resources","portable.flag"), "");
                try { Setup.Destination(path); throw new Exception("Portable accepted"); }
                catch (IOException) {}
            }
            finally { Directory.Delete(path, true); }
            var wizard = new Wizard(path);
            var box = wizard.Get<CheckBox>("Consent");
            Check(box.IsChecked == false, "license must start unchecked");
            wizard.Get<TextBox>("Folder").Text = @"C:\Program Files\PhantomZaiq";
            Render(wizard, "installer-preview");
            Render(wizard, "installer-150", 144);
            Click(wizard, "Install");
            Check(wizard.Get<TextBlock>("Problem").Text.Length > 0, "license gating");
            Click(wizard, "Terms");
            Check(wizard.Get<Grid>("License").Visibility == Visibility.Visible, "license view");
            Check(wizard.Get<TextBox>("LicenseText").Text.Contains("Andrey Morozov"), "license text");
            Click(wizard, "Back");
            Check(box.IsChecked == false, "license not accepted on back");
            Click(wizard, "Terms");
            Click(wizard, "Accept");
            Check(box.IsChecked == true, "license acceptance");
            // Render deterministic frames without timed transitions.
            wizard.Get<Grid>("License").BeginAnimation(UIElement.OpacityProperty, null);
            wizard.Switch("License", false);
            Render(wizard, "installer-license");
            wizard.Switch("Installing", false);
            wizard.Phase(2);
            Check(!wizard.Get<Button>("Close").IsEnabled, "close during installation");
            Render(wizard, "installer-progress");
            wizard.Summary = "Запустите приложение от имени администратора.";
            wizard.Switch("Done", false);
            Check(wizard.Get<Button>("Close").IsEnabled, "close after installation");
            Render(wizard, "installer-done");
            Console.WriteLine("Wizard: paths, agreement, screens and DPI rendering OK");
            return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}
