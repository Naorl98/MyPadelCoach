# Beta hosting on a Windows laptop: run the media service and a Cloudflare quick tunnel, and tell the
# deployed Worker the tunnel's current address.
#
#   powershell -ExecutionPolicy Bypass -File media-service\scripts\start-beta.ps1            # start (idempotent)
#   powershell -ExecutionPolicy Bypass -File media-service\scripts\start-beta.ps1 -Register  # also start at every logon
#   powershell -ExecutionPolicy Bypass -File media-service\scripts\start-beta.ps1 -Stop
#
# Needs: media-service\.venv (pip install -r requirements.txt), media-service\.env with SERVICE_SECRET
# (same value as the Worker secret) and CLOUDFLARE_ACCOUNT_ID, ffmpeg, cloudflared, and a logged-in wrangler.
# A quick tunnel gets a NEW address on every start, so the address is pushed to the Worker as the secret
# MEDIA_SERVICE_URL_OVERRIDE each time. Video analysis runs only while this laptop is on and awake.
param([switch]$Register, [switch]$Stop)
$ErrorActionPreference = 'Stop'
$svc = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $svc
$logs = Join-Path $svc 'work\logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$port = 8090
$taskName = 'MyPadelCoach media service (beta)'

function Write-Log($m) { $line = "$(Get-Date -Format s) $m"; Add-Content -Path (Join-Path $logs 'start-beta.log') -Value $line -Encoding utf8; $line }
function Test-Url($u) { foreach ($i in 1..3) { try { if ((Invoke-WebRequest "$u/healthz" -UseBasicParsing -TimeoutSec 8).StatusCode -eq 200) { return $true } } catch { Start-Sleep -Seconds 2 } }; $false }
function Test-Health { try { (Invoke-WebRequest "http://127.0.0.1:$port/healthz" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { $false } }
function Get-Owned($pattern) { Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like $pattern } }

if ($Stop) {
  Get-Owned "*uvicorn*server:app*--port $port*" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
  Get-Owned "*cloudflared*127.0.0.1:$port*" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
  Write-Log 'stopped'
  return
}

if ($Register) {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  # at logon, and every 10 minutes as a watchdog (the script does nothing when everything is healthy)
  $trigger = @((New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME), (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10)))
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Log "registered scheduled task '$taskName' (runs at logon)"
}

# --- configuration (values are never written to the log)
$cfg = @{}
Get-Content (Join-Path $svc '.env') | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $cfg[$k] = $v.Trim() }
if (-not $cfg['SERVICE_SECRET']) { throw 'SERVICE_SECRET missing in media-service\.env' }
foreach ($k in $cfg.Keys) { if ($k -ne 'CLOUDFLARE_ACCOUNT_ID') { Set-Item "env:$k" $cfg[$k] } }
if ($cfg['WORK_DIR'] -and -not [IO.Path]::IsPathRooted($cfg['WORK_DIR'])) { $env:WORK_DIR = Join-Path $svc $cfg['WORK_DIR'] }
$ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ff) {
  $ff = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $ff) { throw 'ffmpeg not found' }
  $env:PATH = "$($ff.DirectoryName);$env:PATH"
}
$cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cloudflared) { $cloudflared = @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $cloudflared) { throw 'cloudflared not found' }

# --- media service
if (Test-Health) { Write-Log 'media service already running' } else {
  $py = Join-Path $svc '.venv\Scripts\python.exe'
  # Smart App Control can refuse the venv's unsigned launcher stub. The interpreter the venv was made from is
  # signed; it runs the same code with the venv's packages on its path.
  try { & $py -c 'pass' 2>$null | Out-Null; $launcherOk = ($LASTEXITCODE -eq 0) } catch { $launcherOk = $false }
  if (-not $launcherOk) {
    $pyHome = ((Get-Content (Join-Path $svc '.venv\pyvenv.cfg')) | Where-Object { $_ -match '^home\s*=' } | Select-Object -First 1) -replace '^home\s*=\s*', ''
    $py = Join-Path $pyHome.Trim() 'python.exe'
    $env:PYTHONPATH = "$(Join-Path $svc '.venv\Lib\site-packages');$svc"
    Write-Log 'venv launcher blocked; using the base interpreter with the venv packages'
  }
  Start-Process -FilePath $py -ArgumentList '-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', "$port" -WorkingDirectory $svc -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'service.out.log') -RedirectStandardError (Join-Path $logs 'service.err.log')
  $ok = $false
  foreach ($i in 1..40) { Start-Sleep -Milliseconds 750; if (Test-Health) { $ok = $true; break } }
  if (-not $ok) { throw 'media service did not become healthy; see work\logs\service.err.log' }
  Write-Log 'media service started'
}

# --- tunnel (quick tunnel: no account or domain needed; address changes on every start)
$tlog = Join-Path $logs 'tunnel.log'
$url = $null
if (Get-Owned "*cloudflared*127.0.0.1:$port*") {
  $url = (Select-String -Path $tlog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -Last 1).Matches.Value
  if ($url -and (Test-Url $url)) { Write-Log 'tunnel already running' }
  else {
    # a quick tunnel can die silently (sleep, network change) while its process lives on
    Get-Owned "*cloudflared*127.0.0.1:$port*" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
    Write-Log 'tunnel process was running but its address was dead; restarting it'
    $url = $null
  }
}
if (-not $url) {
  Remove-Item $tlog -ErrorAction SilentlyContinue
  Start-Process -FilePath $cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', "http://127.0.0.1:$port", '--logfile', $tlog -WindowStyle Hidden
  foreach ($i in 1..60) {
    Start-Sleep -Seconds 1
    $m = Select-String -Path $tlog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -Last 1
    if ($m) { $url = $m.Matches.Value; break }
  }
  if (-not $url) { throw 'tunnel did not report an address; see work\logs\tunnel.log' }
  Write-Log "tunnel started: $url"
}

# --- tell the Worker (only when the address changed)
$last = Join-Path $logs 'tunnel-url.txt'
if ((Test-Path $last) -and ((Get-Content $last -Raw).Trim() -eq $url)) { Write-Log 'Worker already has this address'; return }
$reachable = $false
foreach ($i in 1..40) { try { if ((Invoke-WebRequest "$url/healthz" -UseBasicParsing -TimeoutSec 8).StatusCode -eq 200) { $reachable = $true; break } } catch { Start-Sleep -Seconds 3 } }
if (-not $reachable) { throw "tunnel address not reachable from outside: $url" }
if ($cfg['CLOUDFLARE_ACCOUNT_ID']) { $env:CLOUDFLARE_ACCOUNT_ID = $cfg['CLOUDFLARE_ACCOUNT_ID'] }
Push-Location (Join-Path $repo 'web')
try {
  # through cmd: Windows PowerShell 5.1 turns wrangler's stderr warnings into terminating errors
  $in = Join-Path $logs 'tunnel-url.pending'
  [IO.File]::WriteAllText($in, $url)
  cmd /c "npx wrangler secret put MEDIA_SERVICE_URL_OVERRIDE --env production < `"$in`" > `"$(Join-Path $logs 'wrangler.log')`" 2>&1"
  $code = $LASTEXITCODE
  Remove-Item $in -ErrorAction SilentlyContinue
  if ($code -ne 0) { throw 'could not update the Worker; see work\logs\wrangler.log (is wrangler logged in?)' }
} finally { Pop-Location }
Set-Content -Path $last -Value $url -Encoding utf8
Write-Log 'Worker updated with the tunnel address'
