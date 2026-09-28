$WshShell = New-Object -comObject WScript.Shell
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$Shortcut = $WshShell.CreateShortcut("$DesktopPath\AI Video Agent.lnk")
$Shortcut.TargetPath = "E:\Antigravity\antigravity\video_agent\start.bat"
$Shortcut.WorkingDirectory = "E:\Antigravity\antigravity\video_agent"
$Shortcut.IconLocation = "E:\Antigravity\antigravity\video_agent\public\logo.ico"
$Shortcut.Description = "AI Video Agent - 100% Automated Professional Video Editor"
$Shortcut.Save()
Write-Host "Shortcut created on Desktop with custom icon!"
