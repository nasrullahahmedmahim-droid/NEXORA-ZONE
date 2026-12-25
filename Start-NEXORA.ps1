param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogDir = Join-Path $ProjectRoot 'logs'
$LogFile = Join-Path $LogDir 'launcher.log'
$PidFile = Join-Path $LogDir 'launcher-process.json'
$Port = 3000
$Url = 'http://localhost:3000'
$NodeExe = $null
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
function Log($Message) { Add-Content -LiteralPath $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message" }
function Show-Status($Message) { Write-Host "`n  NEXORA  |  $Message" -ForegroundColor Cyan }
function Test-NexoraHealth([string]$BaseUrl) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/api/health" -TimeoutSec 3
    $health = $response.Content | ConvertFrom-Json
    return ($health.status -eq 'ok' -and $health.classroomApi -eq 'registered' -and $health.chessApi -eq 'registered' -and $health.studentDirectoryApi -eq 'registered' -and $health.visualApi -eq 'uvie-registered')
  } catch { return $false }
}
function Restart-OwnedNexoraOnPort3000 {
  if (-not (Test-Path -LiteralPath $PidFile)) { return $false }
  try {
    $record = Get-Content -Raw -LiteralPath $PidFile | ConvertFrom-Json
    if ($record.root -ne $ProjectRoot -or [int]$record.port -ne 3000) { return $false }
    $listener = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
      Where-Object { $_.OwningProcess -eq [int]$record.pid } | Select-Object -First 1
    $process = Get-Process -Id ([int]$record.pid) -ErrorAction SilentlyContinue
    if (-not $listener -or -not $process -or $process.Path -ne $record.nodeExe) { return $false }
    if ([Math]::Abs(($process.StartTime - [DateTime]::Parse($record.startedAt)).TotalSeconds) -ge 20) { return $false }
    $details = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.Id)"
    if ($details.CommandLine -notmatch 'tsx.*server\.ts') { return $false }
    Stop-Process -Id $process.Id -ErrorAction Stop
    for ($i = 0; $i -lt 30; $i++) {
      if (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { return $true }
      Start-Sleep -Milliseconds 200
    }
    return $false
  } catch { Log "Could not restart recorded server: $($_.Exception.Message)"; return $false }
}
function Start-NexoraServer([int]$ListenPort) {
  $savedPort = $env:PORT
  $env:PORT = [string]$ListenPort
  try { Start-Process -FilePath $NodeExe -ArgumentList @('node_modules/tsx/dist/cli.mjs','server.ts') -WorkingDirectory $ProjectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $LogDir 'server.out.log') -RedirectStandardError (Join-Path $LogDir 'server.err.log') -PassThru }
  finally { if ($null -eq $savedPort) { Remove-Item Env:PORT -ErrorAction SilentlyContinue } else { $env:PORT = $savedPort } }
}
try {
  Show-Status 'Checking dependencies...'
  if (-not (Test-Path (Join-Path $ProjectRoot 'package.json'))) { throw "package.json was not found at $ProjectRoot" }
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCommand) { $NodeExe = $nodeCommand.Source }
  if (-not $NodeExe) {
    $runtimeNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
    if (Test-Path -LiteralPath $runtimeNode) { $NodeExe = $runtimeNode }
  }
  if (-not $NodeExe) {
    $installedNode = @('C:\Program Files\nodejs\node.exe','C:\Program Files (x86)\nodejs\node.exe') | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($installedNode) { $NodeExe = $installedNode }
  }
  if (-not $NodeExe) { throw 'Node.js was not found. Install Node.js 22 or later, then run this launcher again.' }
  $nodeVersion = & $NodeExe --version
  if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) { throw "Node.js 22 or later is required. Found $nodeVersion at $NodeExe." }
  if (-not (Test-Path (Join-Path $ProjectRoot 'node_modules\tsx\dist\cli.mjs'))) { throw 'Project dependencies are missing. Open a terminal in the project and run npm install once, then retry.' }
  Show-Status 'Connecting to local services...'
  $reuseExisting = Test-NexoraHealth $Url
  $proc = $null
  if ($reuseExisting) {
    Log 'Reused healthy NEXORA server on port 3000.'
  } else {
    if (netstat.exe -ano -p tcp | Select-String -Pattern ':3000\s+.*LISTENING') {
      if (-not (Restart-OwnedNexoraOnPort3000)) {
        throw 'Port 3000 is occupied by an unverified server. Stop that server and retry NEXORA.'
      }
    }
    Show-Status 'Starting application on port 3000...'
    $proc = Start-NexoraServer -ListenPort 3000
    @{ pid = $proc.Id; startedAt = (Get-Date).ToString('o'); root = $ProjectRoot; nodeExe = $NodeExe; port = 3000 } | ConvertTo-Json | Set-Content -LiteralPath $PidFile
    Log "Started server process $($proc.Id) on port 3000."
  }
  Show-Status 'Waiting for website...'
  $ready = $false
  for ($i = 0; $i -lt 45; $i++) {
    if (Test-NexoraHealth $Url) { $ready = $true; break }
    if ($proc) {
      $proc.Refresh()
      if ($proc.HasExited) {
        $tail = Get-Content -LiteralPath (Join-Path $LogDir 'server.err.log') -Tail 12 -ErrorAction SilentlyContinue
        throw "NEXORA exited on port 3000. $($tail -join ' ')"
      }
    }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw "NEXORA did not become healthy on port 3000. Check logs: $LogDir" }
  Show-Status 'NEXORA is ready!'
  Write-Host "  $Url`n  Logs: $LogDir`n" -ForegroundColor Green
  if (-not $NoBrowser) {
    $brave = @('C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe','C:\Program Files (x86)\BraveSoftware\Brave-Browser\Application\brave.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($brave) { Start-Process -FilePath $brave -ArgumentList $Url } else { Start-Process $Url }
  }
} catch {
  Log "ERROR: $($_.Exception.Message)"
  Write-Host "`nNEXORA could not start:`n$($_.Exception.Message)`n`nLog: $LogFile" -ForegroundColor Red
  if ($Host.Name -eq 'ConsoleHost') { Read-Host 'Press Enter to close' | Out-Null }
  exit 1
}
