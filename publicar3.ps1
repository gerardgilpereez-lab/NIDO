Set-Location $PSScriptRoot
Start-Transcript -Path "$PSScriptRoot\publicar-log.txt" -Force | Out-Null
Write-Host "== Nido: publicacion en produccion ==" -ForegroundColor Green
npx --yes vercel deploy --prod --yes --scope nido-6dbf 2>&1
Write-Host "FIN" -ForegroundColor Green
Stop-Transcript | Out-Null
Read-Host "Enter para cerrar"
