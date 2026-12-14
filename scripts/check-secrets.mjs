// Bloquea claves y secretos antes de que lleguen a git.
//   node scripts/check-secrets.mjs            -> archivos preparados (pre-commit)
//   node scripts/check-secrets.mjs --all      -> todos los archivos versionados (CI)
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const all = process.argv.includes('--all');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean);
const files = all ? git('ls-files') : git('diff', '--cached', '--name-only', '--diff-filter=ACMR');

const BAD_NAME = [
  /(^|\/)\.env(\.(?!example$).+)?$/i, /\.(pem|key|p12|pfx|jks|keystore|aab)$/i,
  /(^|\/)(signing-key-info|push-secrets)\.txt$/i, /(^|\/)CLAVES-[^/]*/i,
  /service-account[^/]*\.json$/i, /(^|\/)google-services\.json$/i,
];
const BAD_CONTENT = [
  [/-----BEGIN (RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/, 'clave privada'],
  [/SUPABASE_SERVICE_ROLE_KEY\s*[=:]\s*['"]?[A-Za-z0-9._-]{20,}/, 'service role key de Supabase'],
  [/VAPID_PRIVATE_KEY\s*[=:]\s*['"]?[A-Za-z0-9_-]{20,}/, 'clave privada VAPID'],
  [/\bsb_secret_[A-Za-z0-9_-]{20,}/, 'secret key de Supabase'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'JWT (token/clave de API)'],
  [/\b(ghp|gho|github_pat)_[A-Za-z0-9_]{30,}/, 'token de GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'clave de AWS'],
  [/(store|key)Password\s*=\s*\S{4,}/i, 'contraseña de keystore'],
];
// Este propio archivo y el ejemplo de entorno contienen los patrones/valores de relleno.
const SKIP_CONTENT = new Set(['scripts/check-secrets.mjs', '.env.example', 'package-lock.json']);

const problems = [];
for (const f of files) {
  if (BAD_NAME.some((r) => r.test(f))) { problems.push(`${f}: nombre de archivo sensible`); continue; }
  if (SKIP_CONTENT.has(f)) continue;
  try {
    if (statSync(f).size > 2_000_000) continue;
    const text = readFileSync(f, 'utf8');
    if (text.includes('\0')) continue;
    for (const [re, label] of BAD_CONTENT) if (re.test(text)) problems.push(`${f}: contiene ${label}`);
  } catch { /* borrado o ilegible */ }
}
if (problems.length) {
  console.error('\n⛔ Posible secreto detectado. No se continúa:\n' + problems.map((p) => '  - ' + p).join('\n'));
  console.error('\nQuítalo del commit (git restore --staged <archivo>), añádelo a .gitignore y, si ya estuvo en un commit, rota la clave.\n');
  process.exit(1);
}
console.log(`✔ Sin secretos en ${files.length} archivo(s).`);
