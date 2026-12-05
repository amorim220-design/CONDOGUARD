<#
.SYNOPSIS
  Compila, testa e gera o instalador Windows (.exe) do CondoGuard Portaria.
.DESCRIPTION
  Executa testes unitários (incluindo integridade SQLite WAL e snapshots),
  verificação TypeScript, build web e empacotamento NSIS para Windows x64.
#>
$ErrorActionPreference = "Stop"

Write-Host "==> 1/5 Verificando versão do Node.js (>= 22.14 recomendado para node:sqlite)..." -ForegroundColor Cyan
node -v

Write-Host "==> 2/5 Executando testes unitários e validação SQLite..." -ForegroundColor Cyan
npm test

Write-Host "==> 3/5 Verificando tipos TypeScript..." -ForegroundColor Cyan
npm run lint

Write-Host "==> 4/5 Compilando aplicação web offline..." -ForegroundColor Cyan
npm run build

Write-Host "==> 5/5 Gerando instalador Windows NSIS (requer electron e electron-builder)..." -ForegroundColor Cyan
Write-Host "Caso ainda não tenha instalado as ferramentas de empacotamento desktop:" -ForegroundColor Yellow
Write-Host "  npm install -D electron electron-builder" -ForegroundColor Yellow

if (Test-Path ".\node_modules\.bin\electron-builder.cmd") {
  npm run build:win
  Write-Host "Instalador gerado com sucesso na pasta .\release\" -ForegroundColor Green
} else {
  Write-Host "Build web/local concluído em .\dist\. Instale electron e electron-builder para gerar o .exe em .\release\." -ForegroundColor Green
}
