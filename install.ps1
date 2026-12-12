# Schem Studio installer for Windows (PowerShell):
#   irm https://raw.githubusercontent.com/mathiassol/schemstudio/main/install.ps1 | iex
# Downloads the latest release's setup and runs it silently: the same install as SchemStudio-Installer.exe or the
# setup itself. Later updates come from inside the app.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = 'mathiassol/schemstudio'
Write-Host 'Schem Studio: looking up the latest release...'
$rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'schemstudio-install'; 'Accept' = 'application/vnd.github+json' }
$asset = $rel.assets | Where-Object { $_.name -like '*_x64-setup.exe' } | Select-Object -First 1
if (-not $asset) { throw 'The latest release has no Windows setup.' }
$out = Join-Path $env:TEMP $asset.name
Write-Host "Downloading $($rel.tag_name)..."
Invoke-WebRequest $asset.browser_download_url -OutFile $out -UseBasicParsing
Write-Host 'Installing...'
$p = Start-Process $out -ArgumentList '/S' -Wait -PassThru
Remove-Item $out -ErrorAction SilentlyContinue
if ($p.ExitCode -ne 0) { throw "The setup exited with code $($p.ExitCode)." }
$exe = Join-Path $env:LOCALAPPDATA 'Schem Studio\schem-studio.exe'
if (Test-Path $exe) {
  Write-Host "Installed Schem Studio $($rel.tag_name). Starting it..."
  Start-Process $exe
} else {
  Write-Host "Installed Schem Studio $($rel.tag_name). Find it in the Start menu."
}
