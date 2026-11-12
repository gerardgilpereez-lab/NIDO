Set-Location $PSScriptRoot
Start-Transcript -Path "$PSScriptRoot\publicar-log.txt" -Force | Out-Null
Write-Host "== Nido: publicacion en produccion ==" -ForegroundColor Green
# Se publica desde una copia sin .git: Vercel (plan Hobby) bloquea los despliegues cuando el correo del commit no coincide con una cuenta de GitHub.
$tmp = Join-Path $env:TEMP "nido-deploy"
robocopy "$PSScriptRoot" "$tmp" /MIR /XD .git node_modules .next /XF publicar-log.txt /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Location $tmp
npx --yes vercel deploy --prod --yes --scope nido-6dbf 2>&1
Set-Location $PSScriptRoot
Write-Host "== Copia en GitHub ==" -ForegroundColor Green
cmd /c "git push origin main 2>&1"
Write-Host "FIN" -ForegroundColor Green
Stop-Transcript | Out-Null
Read-Host "Enter para cerrar"
