$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$Desktop = [Environment]::GetFolderPath('Desktop')
$ShortcutPath = Join-Path $Desktop 'NEXORA.lnk'
$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = Join-Path $ProjectRoot 'NEXORA-Launcher.bat'
$Shortcut.WorkingDirectory = $ProjectRoot
$Shortcut.Description = 'Start the NEXORA study workspace'
$Shortcut.IconLocation = Join-Path $ProjectRoot 'public\favicon.ico'
$Shortcut.Save()
Write-Host "Created $ShortcutPath" -ForegroundColor Green
