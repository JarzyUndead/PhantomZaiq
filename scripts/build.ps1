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
            Write-Host "WARNING: PhantomZaiq is running from $TargetDir - close it and re-run (files may be locked)."
        }

        Copy-Item $appAsar (Join-Path $targetRes "app.asar") -Force
        Copy-Item (Join-Path $resDir "config\presets.json") (Join-Path $targetRes "config\presets.json") -Force
        Copy-Item (Join-Path $resDir "config\targets.json") (Join-Path $targetRes "config\targets.json") -Force
        # Preserve existing user settings on update; write default only if missing.
        $settingsTarget = Join-Path $targetRes "core\settings.json"
        if (-not (Test-Path $settingsTarget)) {
            Copy-Item (Join-Path $resDir "core\settings.json") $settingsTarget -Force
        }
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
        Write-Host "Deployed to $TargetDir"
        return $true
    }
    catch {
        Write-Host "WARNING: could not fully update $TargetDir ($($_.Exception.Message)). Run PhantomZaiq-Setup as administrator."
        return $false
    }
}

Write-Host "[4/4] Deploying..."
$targets = @($InstalledDir)
$programFilesTarget = Join-Path $env:ProgramFiles "PhantomZaiq"
if ($programFilesTarget -and (Test-Path $programFilesTarget) -and ($targets -notcontains $programFilesTarget)) {
    $targets += $programFilesTarget
}
$deployedAny = $false
foreach ($t in $targets) {
    if (Deploy-ToTarget $t) { $deployedAny = $true }
}
if (-not $deployedAny) {
    Write-Host "Nothing deployed automatically. Built asset is at $appAsar"
}
