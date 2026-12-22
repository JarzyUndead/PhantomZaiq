param(
    [string]$InstalledDir = "",
    [switch]$NoDeploy,
    [switch]$Release
)

$ErrorActionPreference = "Stop"
if (-not $InstalledDir) { $InstalledDir = Join-Path $env:USERPROFILE "Desktop\Zaiq" }

$scriptsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$forkDir = Split-Path -Parent $scriptsDir
$appDir = Join-Path $forkDir "app-extracted"
$resDir = Join-Path $forkDir "resources"
$buildDir = Join-Path $forkDir "build"
$appAsar = Join-Path $buildDir "app.asar"

New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

Write-Host "[1/4] JS syntax check..."
$uiDir = Join-Path $forkDir "ui"
if (!(Test-Path "$uiDir\node_modules\.bin\vite.cmd")) {
    & npm.cmd --prefix $uiDir ci --no-fund --no-audit
    if ($LASTEXITCODE) {throw "UI dependency install failed"}
}
& npm.cmd --prefix $uiDir run build
if ($LASTEXITCODE) {throw "UI build failed"}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /optimize+ "/out:$resDir\assets\PzMonitor.exe" "$scriptsDir\Monitor.cs"
if ($LASTEXITCODE) {throw "Network monitor build failed"}
& node "$scriptsDir\integrity.js"
if ($LASTEXITCODE) {throw "Manifest build failed"}
$electronDir = Join-Path $appDir "dist"
Get-ChildItem "$electronDir\electron" -Recurse -Filter "*.js" | ForEach-Object {
    & node --check $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Syntax error: $($_.FullName)" }
}

Write-Host "[2/4] Self-test..."
& node (Join-Path $scriptsDir "selftest.js")
if ($LASTEXITCODE -ne 0) { throw "Self-test failed" }
& node --test (Join-Path $scriptsDir "regression.test.js")
if ($LASTEXITCODE -ne 0) { throw "Regression tests failed" }

Write-Host "[3/4] Packing app.asar..."
if (Test-Path $appAsar) { Remove-Item $appAsar -Force }
& cmd /c "npx --yes @electron/asar pack `"$appDir`" `"$appAsar`""
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $appAsar)) { throw "Failed to pack app.asar" }

function Deploy-ToTarget {
    param([string]$TargetDir)

    if (-not (Test-Path $TargetDir)) {
        Write-Host "Install dir $TargetDir not found - skipping"
        return $false
    }
    $targetRes = Join-Path $TargetDir "resources"
    if (-not (Test-Path $targetRes)) {
        Write-Host "Not a PhantomZaiq install dir (no resources): $TargetDir - skipping"
        return $false
    }
    try {
        $running = Get-Process -Name "PhantomZaiq" -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($TargetDir, [System.StringComparison]::OrdinalIgnoreCase) }
        if ($running) {
            Write-Host "WARNING: PhantomZaiq is running from $TargetDir - close it and re-run."
            return $false
        }

        Copy-Item $appAsar (Join-Path $targetRes "app.asar") -Force
        foreach ($file in @("presets.json", "targets.json", "profile-names.json", "dns-bypass.json", "service-domains.json")) {
            Copy-Item (Join-Path $resDir "config\$file") (Join-Path $targetRes "config\$file") -Force
        }
        # Preserve existing user settings on update; write default only if missing.
        $settingsTarget = Join-Path $targetRes "core\settings.json"
        if (-not (Test-Path $settingsTarget)) {
            Copy-Item (Join-Path $resDir "core\settings.json") $settingsTarget -Force
        }
        foreach ($file in @("zaiq-engine.exe", "zaiq-engine-stealth.exe", "WinDivert.dll", "WinDivert64.sys", "NetFltr01.dll", "NetFltr0164.sys", "xray.exe", "XRAY-LICENSE.txt")) {
            Copy-Item (Join-Path $resDir "runtime\bin\$file") (Join-Path $targetRes "runtime\bin\$file") -Force
        }

        # Brand assets: ghost icon, tray icons, license with fork attribution.
        $assetsTarget = Join-Path $targetRes "assets"
        New-Item -ItemType Directory -Force -Path $assetsTarget | Out-Null
        foreach ($asset in @("icon.ico", "icon.png", "tray.png", "tray-off.png", "license.txt", "PzMonitor.exe")) {
            Copy-Item (Join-Path $resDir "assets\$asset") (Join-Path $assetsTarget $asset) -Force
        }

        # Keep user lists untouched; only add auto list if missing or empty.
        $listsTarget = Join-Path $targetRes "runtime\lists"
        $autoTarget = Join-Path $listsTarget "list-auto.txt"
        if (-not (Test-Path $autoTarget) -or (Get-Item $autoTarget).Length -eq 0) {
            Copy-Item (Join-Path $resDir "runtime\lists\list-auto.txt") $autoTarget -Force
        }
        foreach ($file in @("list-main.txt", "list-google.txt", "list-popular.txt", "ipset-telegram.txt")) {
            Copy-Item (Join-Path $resDir "runtime\lists\$file") (Join-Path $listsTarget $file) -Force
        }

        # TgWsProxy (MIT, Flowseal) for the Telegram pill.
        $tgwsTarget = Join-Path $targetRes "tgws"
        New-Item -ItemType Directory -Force -Path $tgwsTarget | Out-Null
        Copy-Item (Join-Path $resDir "tgws\TgWsProxy.exe") (Join-Path $tgwsTarget "TgWsProxy.exe") -Force
        Copy-Item (Join-Path $resDir "tgws\LICENSE.txt") (Join-Path $tgwsTarget "LICENSE.txt") -Force

        # Router helper script and docs for the Router button.
        $routerTarget = Join-Path $targetRes "router"
        New-Item -ItemType Directory -Force -Path $routerTarget | Out-Null
        Copy-Item (Join-Path $forkDir "router\*") $routerTarget -Recurse -Force
        Write-Host "Deployed to $TargetDir"
        return $true
    }
    catch {
        Write-Host "WARNING: could not fully update $TargetDir ($($_.Exception.Message)). Run PhantomZaiq-Setup as administrator."
        return $false
    }
}

if ($Release) {
    & npm.cmd --prefix $uiDir test
    if ($LASTEXITCODE) {throw "UI tests failed"}
    & "$scriptsDir\build-installer.ps1" -SourceInstallDir $InstalledDir
    return
}
if ($NoDeploy) { Write-Host "[4/4] Package only: $appAsar"; return }
Write-Host "[4/4] Deploying..."
$targets = @($InstalledDir)
if ([IO.Path]::GetFullPath($InstalledDir).StartsWith("$env:ProgramFiles\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Use the installer for Program Files"
}
$deployedAny = $false
foreach ($t in $targets) {
    if (Deploy-ToTarget $t) { $deployedAny = $true }
}
if (-not $deployedAny) {
    Write-Host "Nothing deployed automatically. Built asset is at $appAsar"
}
