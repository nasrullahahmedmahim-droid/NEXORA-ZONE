$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$PidFile = Join-Path $ProjectRoot 'logs\launcher-process.json'
if (-not (Test-Path $PidFile)) { Write-Host 'No launcher-owned server process is recorded.'; exit 0 }
$record = Get-Content -Raw -LiteralPath $PidFile | ConvertFrom-Json
try {
  $proc = Get-Process -Id ([int]$record.pid) -ErrorAction SilentlyContinue
  $expectedNode = 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1105-1297-0_26.1105.1297.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe'
  if ($proc -and $proc.Path -eq $expectedNode -and [Math]::Abs(($proc.StartTime - [DateTime]::Parse($record.startedAt)).TotalSeconds) -lt 20) {
    Stop-Process -Id $record.pid -ErrorAction Stop
    Remove-Item -LiteralPath $PidFile -Force
    Write-Host 'Stopped the NEXORA server started by this launcher.' -ForegroundColor Green
  } else { Write-Host 'Recorded process does not match the NEXORA launcher; left it running.' -ForegroundColor Yellow }
} catch { Write-Host "Could not stop the recorded launcher process: $($_.Exception.Message)" -ForegroundColor Red }
