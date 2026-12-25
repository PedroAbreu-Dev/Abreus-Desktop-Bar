# Independent native message loop. EOF releases the reservation, including on a crash.
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'appbar.cs') -ReferencedAssemblies System.Windows.Forms,System.Drawing,System
[Abreus.DesktopEdge]::Run()
