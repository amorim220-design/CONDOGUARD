$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
function Invoke-Npm { & npm.cmd @args; if ($LASTEXITCODE -ne 0) { throw "npm falhou: $args" } }
Invoke-Npm install --no-audit --no-fund
Invoke-Npm test
Invoke-Npm run lint
Invoke-Npm run build:win
$files = @(Get-ChildItem release -Filter '*.exe' -File)
if (!$files.Count) { throw 'Nenhum instalador gerado.' }
$files | ForEach-Object { "$((Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower())  $($_.Name)" } | Set-Content release/SHA256SUMS.txt
