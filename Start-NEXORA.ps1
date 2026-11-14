param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogDir = Join-Path $ProjectRoot 'logs'
$LogFile = Join-Path $LogDir 'launcher.log'
$PidFile = Join-Path $LogDir 'launcher-process.json'
$Url = 'http://localhost:3000'
$NodeExe = $null
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
function Log($Message) { Add-Content -LiteralPath $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message" }
function Show-Status($Message) { Write-Host "`n  NEXORA  |  $Message" -ForegroundColor Cyan }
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
  $existing = $null
  try { $existing = Invoke-WebRequest -Uri "$Url/api/health" -TimeoutSec 2 } catch {}
  $reuseExisting = $false
  if ($existing -and $existing.StatusCode -eq 200) {
    $health = $existing.Content | ConvertFrom-Json
    if ($health.classroomApi -ne 'registered') {
      throw 'Port 3000 is serving an older NEXORA backend without the Live Classroom API. Stop that server process, then run this launcher again.'
    }
    $reuseExisting = $true
    Log 'Reused existing healthy server on port 3000.'
  } else {
    $listenerLine = netstat.exe -ano -p tcp | Select-String -Pattern ':3000\s+.*LISTENING'
    if ($listenerLine) { throw 'Port 3000 is occupied by another application, and it is not a healthy NEXORA server. Close that application or choose another port.' }
    Show-Status 'Starting application...'
    $proc = Start-Process -FilePath $NodeExe -ArgumentList @('node_modules/tsx/dist/cli.mjs','server.ts') -WorkingDirectory $ProjectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $LogDir 'server.out.log') -RedirectStandardError (Join-Path $LogDir 'server.err.log') -PassThru
    @{ pid = $proc.Id; startedAt = (Get-Date).ToString('o'); root = $ProjectRoot } | ConvertTo-Json | Set-Content -LiteralPath $PidFile
    Log "Started server process $($proc.Id)."
    Start-Sleep -Milliseconds 700
    $proc.Refresh()
    if ($proc.HasExited) {
      $tail = Get-Content -LiteralPath (Join-Path $LogDir 'server.err.log') -Tail 12 -ErrorAction SilentlyContinue
      if (($tail -join ' ') -match 'EADDRINUSE') { $reuseExisting = $true; $proc = $null; Log 'Another server owns port 3000; checking whether it is healthy NEXORA.' }
      else { throw "NEXORA server exited during startup. $($tail -join ' ')" }
    }
  }
  Show-Status 'Waiting for website...'
  $ready = $false
  for ($i = 0; $i -lt 45; $i++) {
    try { $response = Invoke-WebRequest -Uri "$Url/api/health" -TimeoutSec 2; if ($response.StatusCode -eq 200) { $ready = $true; break } } catch {}
    if ($proc) {
      $proc.Refresh()
      if ($proc.HasExited) {
        $tail = Get-Content -LiteralPath (Join-Path $LogDir 'server.err.log') -Tail 12 -ErrorAction SilentlyContinue
        if (($tail -join ' ') -match 'EADDRINUSE') { $reuseExisting = $true; $proc = $null; Log 'Another server owns port 3000; checking whether it is healthy NEXORA.' }
        else { throw "NEXORA server exited during startup. $($tail -join ' ')" }
      }
    }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw "NEXORA did not become healthy. Check logs: $LogDir" }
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
