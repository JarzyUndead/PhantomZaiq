param([switch]$PreviewOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'installer'
$stage = Join-Path $src 'stage'
$assets = Join-Path $root 'resources\assets'
$framework = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$version = (Get-Content "$root\app-extracted\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
python "$PSScriptRoot\make_installer_assets.py"
if ($LASTEXITCODE) { throw 'Unable to prepare artwork' }
@"
[assembly: System.Reflection.AssemblyVersion("$version.0")]
[assembly: System.Reflection.AssemblyFileVersion("$version.0")]
[assembly: System.Reflection.AssemblyInformationalVersion("$version")]
"@ | Set-Content "$stage\Version.cs" -Encoding UTF8

$common = @(
    '/nologo', '/platform:x64', '/codepage:65001', '/optimize+',
    "/reference:$framework\WPF\PresentationFramework.dll", "/reference:$framework\WPF\PresentationCore.dll",
    "/reference:$framework\WPF\WindowsBase.dll", '/reference:System.Xaml.dll', '/reference:System.Windows.Forms.dll',
    "/resource:$src\Wizard.xaml,view", "/resource:$assets\license.txt,license", "/resource:$stage\art.png,art",
    "/resource:$assets\icon.png,icon", "/win32icon:$assets\icon.ico",
    "$src\Setup.cs", "$src\Wizard.cs", "$stage\Version.cs"
)

if ($PreviewOnly) {
    $size = if (Test-Path "$stage\files.txt") { Get-Content "$stage\files.txt" -TotalCount 1 } else { '333' }
    $size | Set-Content "$stage\preview-size.txt" -Encoding ASCII
    & "$framework\csc.exe" /target:exe /main:Preview "/resource:$stage\preview-size.txt,files" "/out:$stage\Preview.exe" @common "$src\Preview.cs"
    if ($LASTEXITCODE) { throw "Preview build failed" }
    Push-Location $stage
    try {
        & "$stage\Preview.exe"
        if ($LASTEXITCODE) { throw "Preview failed" }
    } finally { Pop-Location }
    return
}

$app = Join-Path $stage 'app'
if (Test-Path "$app\resources\portable.flag") { throw 'Build wizard before adding Portable data' }
$files = Get-ChildItem -LiteralPath $app -File -Recurse
$size = [math]::Ceiling(($files | Measure-Object -Sum Length).Sum / 1MB) + 1
$manifest = @(
    $size
    (Get-FileHash "$stage\install.exe" -Algorithm SHA256).Hash
    foreach ($item in $files) {
        $relative = $item.FullName.Substring($app.Length + 1)
        (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash + '  ' + $relative
    }
)
$manifest | Set-Content -LiteralPath "$stage\files.txt" -Encoding UTF8
$out = "$root\dist\PhantomZaiq-Setup-$version.exe"
& "$framework\csc.exe" /target:winexe "/out:$out" "/win32manifest:$src\Setup.manifest" "/resource:$stage\files.txt,files" "/resource:$stage\install.exe,worker" @common
if ($LASTEXITCODE) { throw 'Setup build failed' }
