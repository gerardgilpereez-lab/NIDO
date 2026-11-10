Set-Location $PSScriptRoot
Start-Transcript -Path "$PSScriptRoot\publicar-log.txt" -Force | Out-Null
$scope = "nido-6dbf"
Write-Host "== Nido: variables y publicacion (con registro) ==" -ForegroundColor Green

function vercel { npx --yes vercel @args }

$nombres = @("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY")
foreach ($linea in Get-Content .env.local) {
  foreach ($n in $nombres) {
    if ($linea -match "^$n=(.*)$") {
      $valor = $Matches[1].Trim().Trim('"')
      Write-Host "Guardando $n (longitud $($valor.Length))..."
      vercel env rm $n production --yes --scope $scope 2>&1 | Out-Null
      $valor | npx --yes vercel env add $n production --scope $scope 2>&1
      Write-Host "  codigo de salida: $LASTEXITCODE"
    }
  }
}

Write-Host "Variables actuales en Vercel:"
vercel env ls production --scope $scope 2>&1

Write-Host "Publicando en produccion..."
vercel deploy --prod --yes --scope $scope 2>&1
Write-Host "FIN" -ForegroundColor Green
Stop-Transcript | Out-Null
Read-Host "Enter para cerrar"
