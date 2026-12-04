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

# Use Atlas profile automatically if MONGODB_URI is set
$profileArg = if ($env:MONGODB_URI) { '"-Dspring-boot.run.profiles=atlas"' } else { "" }

# Start Core Backend (:8081 + auto-starts ML v2 on :8000) and API Gateway (:8080) simultaneously
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; `$env:JAVA_HOME='$env:JAVA_HOME'; .\mvnw.cmd spring-boot:run $profileArg"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\gateway'; `$env:JAVA_HOME='$env:JAVA_HOME'; .\mvnw.cmd spring-boot:run"

if (-not $NoFrontend) {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npx vite --host 127.0.0.1 --port 5173"
}

Write-Host "Started Core Backend (:8081 + ML :8000), API Gateway (:8080)$(if (-not $NoFrontend) { ', and Vite (:5173)' })." -ForegroundColor Green
