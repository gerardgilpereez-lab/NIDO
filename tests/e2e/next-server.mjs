/**
 * Arranca Next para E2E con las variables de Supabase fijadas al mock de pruebas.
 * El preload sustituye process.env por un proxy, así que .env.local no puede
 * sobrescribirlas; el fichero real nunca se lee ni se modifica.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const PORT = process.env.E2E_PORT ?? '3100';
// NODE_OPTIONS no admite comillas con espacios: copiamos el preload a una ruta sin ellos.
const preloadDir = path.join(tmpdir(), 'opencode');
mkdirSync(preloadDir, { recursive: true });
const preload = path.join(preloadDir, 'nido-e2e-lock.cjs');
copyFileSync(path.join(root, 'tests', 'e2e', 'lock-env.cjs'), preload);
const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');

const env = {
  ...process.env,
  MOCK_SUPABASE_PORT: process.env.MOCK_SUPABASE_PORT ?? '3101',
  E2E_PORT: PORT,
  NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require=${preload}`].filter(Boolean).join(' '),
};

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [nextBin, ...args], {
      cwd: root,
      env,
      stdio: 'inherit',
      shell: false,
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

if (await run(['build']) !== 0) process.exit(1);
process.exit(await run(['start', '--port', PORT]));
