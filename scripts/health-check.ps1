$ErrorActionPreference = "Stop"

function CheckReady($name, $url) {
  Write-Host ("Checking {0} -> {1}" -f $name, $url)
  try {
    $resp = Invoke-WebRequest -UseBasicParsing -Method Get -Uri $url -TimeoutSec 3
    if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300) {
      Write-Host ("  OK ({0})" -f $resp.StatusCode)
      return $true
    }
    Write-Host ("  NOT OK ({0})" -f $resp.StatusCode)
    return $false
  } catch {
    Write-Host ("  FAILED: {0}" -f $_.Exception.Message)
    return $false
  }
}

Write-Host "docker compose ps (container health state):"
docker compose ps

$ok = $true

$ok = (CheckReady "id-service" "http://localhost:3003/readyz") -and $ok
$ok = (CheckReady "api-service" "http://localhost:3001/readyz") -and $ok
$ok = (CheckReady "redirect-service" "http://localhost:3002/readyz") -and $ok
$ok = (CheckReady "analytics-service" "http://localhost:3004/readyz") -and $ok

if (-not $ok) {
  Write-Host "One or more services are NOT ready."
  exit 1
}

Write-Host "All services reported ready."
exit 0

