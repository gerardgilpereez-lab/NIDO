Set-Location $PSScriptRoot
function vercel { npx --yes vercel @args }
Write-Host "== Nido: publicando en Vercel ==" -ForegroundColor Green

Write-Host "1/3 Creando/enlazando el proyecto..."
vercel link --yes --project nido --scope nido-6dbf
if ($LASTEXITCODE -ne 0) { Write-Host "Fallo al enlazar el proyecto." -ForegroundColor Red; Read-Host "Enter para cerrar"; exit 1 }

Write-Host "2/3 Subiendo las variables de entorno desde .env.local..."
$nombres = @("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY")
foreach ($linea in Get-Content .env.local) {
  foreach ($n in $nombres) {
    if ($linea -match "^$n=(.*)$") {
      $valor = $Matches[1].Trim().Trim('"')
      vercel env rm $n production --yes --scope nido-6dbf 2>$null | Out-Null
      vercel env add $n production --value $valor --yes --scope nido-6dbf
      if ($LASTEXITCODE -ne 0) {
        $valor | vercel env add $n production --scope nido-6dbf
      }
    }
  }
}

Write-Host "3/3 Publicando (puede tardar un par de minutos)..."
vercel deploy --prod --yes --scope nido-6dbf
Write-Host ""
Write-Host "Copia la direccion 'Production' o 'Aliased' de arriba y pasasela a Claude." -ForegroundColor Green
Read-Host "Enter para cerrar"
