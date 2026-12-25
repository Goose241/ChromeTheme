# Register the Hart Midnight Neon Chrome Native Messaging updater (current user, no admin required)
$ErrorActionPreference = "Stop"

$manifestPath = Join-Path $PSScriptRoot "com.allenhart.midnight_neon.json"
$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.allenhart.midnight_neon"

New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name "(Default)" -Value $manifestPath -Type String

Write-Host "Registered Chrome Native Messaging host:" -ForegroundColor Cyan
Write-Host "  Registry : $regPath"
Write-Host "  Manifest : $manifestPath"
