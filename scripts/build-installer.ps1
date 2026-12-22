param(
    [string]$SourceInstallDir = "",
    [string]$Makensis = "",
    [string]$CertificateThumbprint = ""
)

$ErrorActionPreference = "Stop"
if (-not $SourceInstallDir) { $SourceInstallDir = Join-Path $env:USERPROFILE "Desktop\Zaiq" }

$scriptsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$forkDir = Split-Path -Parent $scriptsDir
$installerDir = Join-Path $forkDir "installer"
$stageDir = Join-Path $installerDir "stage"
$appStage = Join-Path $stageDir "app"
$userStage = Join-Path $stageDir "user"
$resSrc = Join-Path $forkDir "resources"
$buildAsar = Join-Path $forkDir "build\app.asar"
$version = (Get-Content "$forkDir\app-extracted\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') {throw "Invalid application version"}

if (-not (Test-Path $buildAsar)) { throw "build\app.asar not found - run scripts\build.ps1 first" }
if (-not (Test-Path (Join-Path $SourceInstallDir "PhantomZaiq.exe"))) { throw "PhantomZaiq.exe not found in $SourceInstallDir" }
if ($CertificateThumbprint) {
    $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert |
        Where-Object { $_.Thumbprint -eq $CertificateThumbprint -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) } |
        Select-Object -First 1
    if (-not $cert) { throw "No matching code signing certificate" }
}
function Sign-ReleaseFile([string]$FilePath) {
    if (-not $CertificateThumbprint) { return }
    $sig = Set-AuthenticodeSignature -FilePath $FilePath -Certificate $cert -HashAlgorithm SHA256
    if ($sig.Status -ne "Valid") { throw "Signature verification failed: $($sig.Status)" }
}

if (-not $Makensis) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Temp\opencode\nsis\nsis-3.11\makensis.exe"),
        "C:\Program Files (x86)\NSIS\makensis.exe",
        "C:\Program Files\NSIS\makensis.exe"
    )
    foreach ($c in $candidates) { if (Test-Path $c) { $Makensis = $c; break } }
}
if (-not $Makensis -or -not (Test-Path $Makensis)) { throw "makensis.exe not found. Install NSIS 3 or pass -Makensis <path>" }

Write-Host "[1/6] Preparing staging directories..."
if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $appStage, (Join-Path $userStage "core"), (Join-Path $userStage "lists") | Out-Null

Write-Host "[2/6] Copying Electron runtime..."
$rootFiles = @(
    "chrome_100_percent.pak", "chrome_200_percent.pak", "d3dcompiler_47.dll", "ffmpeg.dll",
    "icudtl.dat", "libEGL.dll", "libGLESv2.dll", "LICENSE.electron.txt", "LICENSE.md",
    "LICENSES.chromium.html", "PhantomZaiq.exe", "PhantomZaiq.ico", "resources.pak",
    "snapshot_blob.bin", "uninstallerIcon.ico", "v8_context_snapshot.bin", "vk_swiftshader.dll",
    "vk_swiftshader_icd.json", "vulkan-1.dll"
)
foreach ($f in $rootFiles) {
    $src = Join-Path $SourceInstallDir $f
    if (-not (Test-Path $src)) { throw "Missing runtime file: $src" }
    Copy-Item $src (Join-Path $appStage $f) -Force
}
Copy-Item (Join-Path $SourceInstallDir "locales") (Join-Path $appStage "locales") -Recurse -Force
& node "$forkDir\ui\version.mjs" "$appStage\PhantomZaiq.exe"
if ($LASTEXITCODE) {throw "Unable to update runtime version"}
Sign-ReleaseFile (Join-Path $appStage "PhantomZaiq.exe")

Write-Host "[3/6] Copying PhantomZaiq resources..."
$appRes = Join-Path $appStage "resources"
New-Item -ItemType Directory -Force -Path $appRes | Out-Null
Copy-Item $buildAsar (Join-Path $appRes "app.asar") -Force
Copy-Item (Join-Path $SourceInstallDir "resources\elevate.exe") (Join-Path $appRes "elevate.exe") -Force
foreach ($dir in @("assets", "config", "runtime")) {
    Copy-Item (Join-Path $resSrc $dir) (Join-Path $appRes $dir) -Recurse -Force
}
Copy-Item (Join-Path $forkDir "router") (Join-Path $appRes "router") -Recurse -Force

$tgwsDst = Join-Path $appRes "tgws"
New-Item -ItemType Directory -Force -Path $tgwsDst | Out-Null
Copy-Item (Join-Path $resSrc "tgws\TgWsProxy.exe") (Join-Path $tgwsDst "TgWsProxy.exe") -Force
Copy-Item (Join-Path $resSrc "tgws\LICENSE.txt") (Join-Path $tgwsDst "LICENSE.txt") -Force

# User-preserved files: move defaults out of app stage into user stage.
$listsApp = Join-Path $appRes "runtime\lists"
$listsUser = Join-Path $userStage "lists"
Get-ChildItem -LiteralPath $listsApp -File | Where-Object {
    $_.Name -match '(-active\.txt|\.(log|tmp|bak))$'
} | Remove-Item -Force
foreach ($f in @("list-auto.txt", "list-main-user.txt", "list-exclude-user.txt", "ipset-exclude-user.txt")) {
    $src = Join-Path $listsApp $f
    if (-not (Test-Path $src)) { throw "Missing default user list: $src" }
    Copy-Item $src (Join-Path $listsUser $f) -Force
    Remove-Item $src -Force
}
$coreApp = Join-Path $appRes "core"
if (Test-Path $coreApp) { Remove-Item $coreApp -Recurse -Force }
foreach ($f in @("settings.json", "profiles.json")) {
    $src = Join-Path $resSrc "core\$f"
    if (-not (Test-Path $src)) { throw "Missing default core file: $src" }
    Copy-Item $src (Join-Path $userStage "core\$f") -Force
}

Write-Host "[4/6] Compiling NSIS worker..."
# Only remove files shipped by this installer. Leave user data and unrelated files alone.
$deleteCommands = @(
    foreach ($item in (Get-ChildItem -LiteralPath $appStage -Recurse -File)) {
        $relative = $item.FullName.Substring($appStage.Length + 1).Replace('$', '$$')
        'Delete "$INSTDIR\' + $relative + '"'
    }
    foreach ($item in (Get-ChildItem -LiteralPath $appStage -Recurse -Directory | Sort-Object { $_.FullName.Length } -Descending)) {
        $relative = $item.FullName.Substring($appStage.Length + 1).Replace('$', '$$')
        'RMDir "$INSTDIR\' + $relative + '"'
    }
)
$deleteCommands | Set-Content -LiteralPath (Join-Path $stageDir "uninstall-files.nsh") -Encoding UTF8
$distDir = Join-Path $forkDir "dist"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null
Push-Location $installerDir
try {
    & $Makensis "/INPUTCHARSET" "UTF8" "/DAPP_VERSION=$version" "installer.nsi"
    if ($LASTEXITCODE -ne 0) { throw "makensis failed with code $LASTEXITCODE" }
}
finally {
    Pop-Location
}

Write-Host "[5/6] Embedding the installer, artwork and license in the WPF wizard..."
Sign-ReleaseFile (Join-Path $stageDir "install.exe")
& "$scriptsDir\build-wizard.ps1"
if ($LASTEXITCODE) { throw 'Wizard build failed' }

Write-Host "[6/6] Result:"
$out = Join-Path $distDir "PhantomZaiq-Setup-$version.exe"
if (-not (Test-Path $out)) { throw "Installer was not created: $out" }
Sign-ReleaseFile $out
$item = Get-Item $out
$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $($item.Name)" | Set-Content "$out.sha256" -Encoding ASCII
Write-Host ("{0} ({1:N1} MB)" -f $item.FullName, ($item.Length / 1MB))

# Build the archive only after NSIS has finished reading the clean stage.
$portable = Join-Path $distDir "PhantomZaiq-Portable-$version.zip"
Copy-Item "$userStage\core" "$appRes\core" -Recurse
Copy-Item "$listsUser\*" $listsApp -Force
New-Item -ItemType File -Path "$appRes\portable.flag" | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
if(Test-Path $portable){ Remove-Item $portable -Force }
[IO.Compression.ZipFile]::CreateFromDirectory($appStage,$portable)
$portableHash = (Get-FileHash $portable -Algorithm SHA256).Hash.ToLowerInvariant()
"$portableHash  $(Split-Path $portable -Leaf)" | Set-Content "$portable.sha256" -Encoding ASCII
Write-Host $portable
