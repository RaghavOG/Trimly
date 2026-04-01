$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:8080"

Write-Host "1) Creating short URL..."
$createBody = @{ longUrl = "https://example.com" } | ConvertTo-Json
$create = Invoke-RestMethod -Method Post -Uri "$baseUrl/api/v1/shorten" -ContentType "application/json" -Body $createBody

$shortCode = $create.shortCode
$shortUrl = $create.shortUrl
Write-Host "   shortCode=$shortCode"
Write-Host "   shortUrl=$shortUrl"

Write-Host "2) Hitting redirect endpoint (expect 302)..."
$redirectResponse = $null
try {
  # Prevent following redirects so we can read Location header.
  Invoke-WebRequest -Method Get -Uri "$baseUrl/$shortCode" -MaximumRedirection 0 | Out-Null
} catch {
  $redirectResponse = $_.Exception.Response
}

if (-not $redirectResponse) {
  throw "Redirect did not return a 302 (no response captured)."
}

$statusCode = $redirectResponse.StatusCode.value__
$location = $redirectResponse.Headers.Location
Write-Host "   statusCode=$statusCode"
Write-Host "   Location=$location"

Write-Host "3) Fetching stats (click counter)..."
$stats = Invoke-RestMethod -Method Get -Uri "$baseUrl/api/v1/stats/$shortCode"
Write-Host "   clicks=$($stats.clicks)"

Write-Host "Smoke test complete."

