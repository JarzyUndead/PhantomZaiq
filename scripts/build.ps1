param(
    [string]$InstalledDir = "C:\Users\egorv\Desktop\Zaiq"
)

$ErrorActionPreference = "Stop"

$scriptsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$forkDir = Split-Path -Parent $scriptsDir
$appDir = Join-Path $forkDir "app-extracted"
$resDir = Join-Path $forkDir "resources"
$buildDir = Join-Path $forkDir "build"
$appAsar = Join-Path $buildDir "app.asar"

New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

Write-Host "[1/4] JS syntax check..."
$electronDir = Join-Path $appDir "dist\electron\electron"
Get-ChildItem $electronDir -Recurse -Filter "*.js" | ForEach-Object {
    & node --check $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Syntax error: $($_.FullName)" }
}

Write-Host "[2/4] Self-test..."
& node (Join-Path $scriptsDir "selftest.js")
if ($LASTEXITCODE -ne 0) { throw "Self-test failed" }

Write-Host "[3/4] Packing app.asar..."
if (Test-Path $appAsar) { Remove-Item $appAsar -Force }
& cmd /c "npx --yes @electron/asar pack `"$appDir`" `"$appAsar`""
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $appAsar)) { throw "Failed to pack app.asar" }

if (-not (Test-Path $InstalledDir)) {
    Write-Host "Install dir $InstalledDir not found - built asset is at $appAsar"
    return
}
if (Get-Process -Name "Zaiq" -ErrorAction SilentlyContinue) {
    throw "Close Zaiq first: installed app files are in use"
}

Write-Host "[4/4] Deploying to $InstalledDir ..."
$targetRes = Join-Path $InstalledDir "resources"
Copy-Item $appAsar (Join-Path $targetRes "app.asar") -Force
Copy-Item (Join-Path $resDir "config\presets.json") (Join-Path $targetRes "config\presets.json") -Force
Copy-Item (Join-Path $resDir "config\targets.json") (Join-Path $targetRes "config\targets.json") -Force
Copy-Item (Join-Path $resDir "core\settings.json") (Join-Path $targetRes "core\settings.json") -Force
Copy-Item (Join-Path $resDir "runtime\bin\zaiq-engine.exe") (Join-Path $targetRes "runtime\bin\zaiq-engine.exe") -Force

# Brand assets: ghost icon, tray icons, license with fork attribution.
$assetsTarget = Join-Path $targetRes "assets"
New-Item -ItemType Directory -Force -Path $assetsTarget | Out-Null
foreach ($asset in @("icon.ico", "icon.png", "tray.png", "tray-off.png", "license.txt")) {
    Copy-Item (Join-Path $resDir "assets\$asset") (Join-Path $assetsTarget $asset) -Force
}

# Keep user lists untouched; only add auto list if missing or empty.
$listsTarget = Join-Path $targetRes "runtime\lists"
$autoTarget = Join-Path $listsTarget "list-auto.txt"
if (-not (Test-Path $autoTarget) -or (Get-Item $autoTarget).Length -eq 0) {
    Copy-Item (Join-Path $resDir "runtime\lists\list-auto.txt") $autoTarget -Force
}
Copy-Item (Join-Path $resDir "runtime\lists\list-popular.txt") (Join-Path $listsTarget "list-popular.txt") -Force

# TgWsProxy (MIT, Flowseal) for the Telegram pill.
$tgwsTarget = Join-Path $targetRes "tgws"
New-Item -ItemType Directory -Force -Path $tgwsTarget | Out-Null
Copy-Item (Join-Path $resDir "tgws\TgWsProxy.exe") (Join-Path $tgwsTarget "TgWsProxy.exe") -Force
Copy-Item (Join-Path $resDir "tgws\LICENSE.txt") (Join-Path $tgwsTarget "LICENSE.txt") -Force

# Router helper script and docs for the Router button.
$routerTarget = Join-Path $targetRes "router"
New-Item -ItemType Directory -Force -Path $routerTarget | Out-Null
Copy-Item (Join-Path $forkDir "router\*") $routerTarget -Recurse -Force

Write-Host "Done. Run Zaiq as administrator."
