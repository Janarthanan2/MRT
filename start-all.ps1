param(
  [switch]$NoFrontend
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $root ".env"

# Auto-detect JDK 17+ if JAVA_HOME is missing or older than 17
if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\javac.exe") -or ($env:JAVA_HOME -notmatch "1[7-9]|2\d")) {
  $javac = Get-ChildItem "C:\Program Files" -Filter "javac.exe" -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match "jdk-1[7-9]|jdk-2\d" } |
    Select-Object -First 1
  if (-not $javac) {
    Write-Error "JDK 17+ not found. Install it with: winget install EclipseAdoptium.Temurin.17.JDK"
    exit 1
  }
  $env:JAVA_HOME = $javac.Directory.Parent.FullName
}
Write-Host "Using JAVA_HOME=$env:JAVA_HOME" -ForegroundColor Cyan

function Test-PortListening([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# Load MONGODB_URI from environment or local gitignored .env
if (-not $env:MONGODB_URI -and (Test-Path $envFile)) {
  $match = Get-Content $envFile | Where-Object { $_ -match "^\s*MONGODB_URI\s*=" } | Select-Object -First 1
  if ($match) {
    $env:MONGODB_URI = ($match -replace '^\s*MONGODB_URI\s*=\s*"?(.*?)"?\s*$', '$1').Trim()
  }
}

if (-not $env:MONGODB_URI) {
  $inputUri = Read-Host "Enter MongoDB Atlas MONGODB_URI (mongodb+srv://...)"
  if (-not $inputUri) {
    Write-Error "MONGODB_URI is required to connect to MongoDB Atlas."
    exit 1
  }
  $env:MONGODB_URI = $inputUri.Trim().Trim('"').Trim("'")
  Set-Content -Path $envFile -Value "MONGODB_URI=`"$($env:MONGODB_URI)`"" -Encoding UTF8
  Write-Host "Saved MONGODB_URI to local .env (gitignored) for future runs." -ForegroundColor Green
}

# Ensure database name /mrt_metal_mart is present in the URI
if ($env:MONGODB_URI -match "^mongodb\+srv://[^/]+/?(\?.*)?$") {
  if ($env:MONGODB_URI -match "\?") {
    $parts = $env:MONGODB_URI -split "\?", 2
    $env:MONGODB_URI = $parts[0].TrimEnd('/') + "/mrt_metal_mart?" + $parts[1]
  } else {
    $env:MONGODB_URI = $env:MONGODB_URI.TrimEnd('/') + "/mrt_metal_mart?retryWrites=true&w=majority"
  }
}

# Start Unified Backend + API Gateway (:8080, auto-starts ML v2 on :8000) connected to MongoDB Atlas
if (-not (Test-PortListening 8080)) {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='MRT Backend + API Gateway (8080 + Atlas + ML 8000)'; Set-Location '$root\backend'; `$env:JAVA_HOME='$env:JAVA_HOME'; `$env:MONGODB_URI='$env:MONGODB_URI'; .\mvnw.cmd spring-boot:run"
} else {
  Write-Host "Backend + API Gateway already listening on :8080 (skipped)." -ForegroundColor Yellow
}

if (-not $NoFrontend) {
  if (-not (Test-PortListening 5173)) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='MRT Frontend Vite (5173)'; Set-Location '$root'; npx vite --host 127.0.0.1 --port 5173"
  } else {
    Write-Host "Vite Frontend already listening on :5173 (skipped)." -ForegroundColor Yellow
  }
}

Write-Host "Started Unified Backend + API Gateway on :8080 (MongoDB Atlas + ML :8000)$(if (-not $NoFrontend) { ' and Vite (:5173)' })." -ForegroundColor Green
