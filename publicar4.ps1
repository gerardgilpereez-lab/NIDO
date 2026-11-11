Start-Transcript -Path "$PSScriptRoot\publicar-log.txt" -Force | Out-Null
Set-Location $PSScriptRoot
Get-Content "$PSScriptRoot\push-secrets.txt" | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.+)$') {
    $n = $Matches[1]; $v = $Matches[2]
    Write-Host "Configurando $n"
    npx --yes vercel env rm $n production --yes --scope nido-6dbf 2>$null | Out-Null
    $v | npx --yes vercel env add $n production --scope nido-6dbf
  }
}
npx --yes vercel deploy --prod --yes --scope nido-6dbf
Write-Host "FIN"
Stop-Transcript | Out-Null
Read-Host "Pulsa Enter para cerrar"
