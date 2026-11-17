import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // fileURLToPath (no .pathname) porque la ruta del proyecto puede llevar espacios u otros
  // caracteres que una URL codifica (p. ej. "APP FAMILIAR" → "APP%20FAMILIAR"); .pathname
  // deja esa codificación tal cual y el alias apuntaría a una ruta que no existe en disco.
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 180_000, fileParallelism: false },
});
