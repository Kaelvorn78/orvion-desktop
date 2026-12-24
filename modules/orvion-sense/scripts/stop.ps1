$ErrorActionPreference = 'SilentlyContinue'
$procs = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -like 'python*' -and $_.CommandLine -match '-m\s+orvion_sense\b'
}
if (-not $procs) {
  Write-Host 'Orvion Sense n''est pas en cours d''execution.'
  exit 0
}
foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force
  Write-Host "Arrete PID $($p.ProcessId)"
}
