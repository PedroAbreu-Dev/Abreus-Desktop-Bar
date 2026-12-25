# Read the form factor only. Do not query hardware identifiers.
$ErrorActionPreference = 'SilentlyContinue'
$enclosure = Get-CimInstance Win32_SystemEnclosure -Property ChassisTypes -OperationTimeoutSec 3
$system = Get-CimInstance Win32_ComputerSystem -Property PCSystemType -OperationTimeoutSec 3
Add-Type -AssemblyName System.Windows.Forms
$flags = [System.Windows.Forms.SystemInformation]::PowerStatus.BatteryChargeStatus
$hasBattery = $null
if ($null -ne $flags -and [int]$flags -ne 255) { $hasBattery = ([int]$flags -band 128) -eq 0 }
[ordered]@{
  chassis = @($enclosure.ChassisTypes)
  pcType = [int]$system.PCSystemType
  battery = $hasBattery
} | ConvertTo-Json -Compress
