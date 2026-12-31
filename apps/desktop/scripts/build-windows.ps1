# Compila el instalador nativo (.exe NSIS y .msi) en Windows 11 con 1 comando.
$ErrorActionPreference = "Stop"

Write-Host "==> Verificando herramientas..." -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js 20+ no encontrado. Instálalo desde https://nodejs.org/"
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "Rust/Cargo no encontrado. Instálalo desde https://rustup.rs/"
}

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
Push-Location $RepoRoot
try {
    Write-Host "==> Instalando dependencias npm..." -ForegroundColor Cyan
    npm install

    Write-Host "==> Ejecutando tests unitarios..." -ForegroundColor Cyan
    npm test
    npm run typecheck
    cargo test --manifest-path apps/desktop/src-tauri/crates/widget_core/Cargo.toml

    Write-Host "==> Compilando widget nativo Windows 11 (Tauri v2)..." -ForegroundColor Green
    npm run tauri -- build

    Write-Host ""
    Write-Host "Instaladores generados en:" -ForegroundColor Green
    Write-Host "  apps\desktop\src-tauri\target\release\bundle\nsis\"
    Write-Host "  apps\desktop\src-tauri\target\release\bundle\msi\"
} finally {
    Pop-Location
}
