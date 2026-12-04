param(
  [switch]$NoFrontend
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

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

# Require MongoDB Atlas URI (never fall back to local embedded MongoDB)
if (-not $env:MONGODB_URI) {
  $env:MONGODB_URI = Read-Host "Enter MONGODB_URI (mongodb+srv://...)"
}
if (-not $env:MONGODB_URI) {
  Write-Error "MONGODB_URI is required to connect to MongoDB Atlas."
  exit 1
}

$atlasCmd = "`$env:SPRING_PROFILES_ACTIVE='atlas';"

# Start Core Backend (:8081 + auto-starts ML v2 on :8000) and API Gateway (:8080) simultaneously
if (-not (Test-PortListening 8081)) {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='MRT Core Backend (8081 + ML 8000)'; Set-Location '$root\backend'; `$env:JAVA_HOME='$env:JAVA_HOME'; $atlasCmd .\mvnw.cmd spring-boot:run"
} else {
  Write-Host "Core Backend already listening on :8081 (skipped)." -ForegroundColor Yellow
}

if (-not (Test-PortListening 8080)) {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='MRT API Gateway (8080)'; Set-Location '$root\gateway'; `$env:JAVA_HOME='$env:JAVA_HOME'; .\mvnw.cmd spring-boot:run"
} else {
  Write-Host "API Gateway already listening on :8080 (skipped)." -ForegroundColor Yellow
}

if (-not $NoFrontend) {
  if (-not (Test-PortListening 5173)) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='MRT Frontend Vite (5173)'; Set-Location '$root'; npx vite --host 127.0.0.1 --port 5173"
  } else {
    Write-Host "Vite Frontend already listening on :5173 (skipped)." -ForegroundColor Yellow
  }
}

Write-Host "Started Core Backend (:8081 + ML :8000), API Gateway (:8080)$(if (-not $NoFrontend) { ', and Vite (:5173)' })." -ForegroundColor Green
