import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const sha256 = (s: string) => createHash('sha256').update(s).digest('base64');

function sourceFiles(dir: URL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [fileURLToPath(path)] : [];
  });
}

function configuredHashes(config: string, block: string) {
  const body = config.match(new RegExp(`const ${block} = \\[([\\s\\S]*?)\\];`))?.[1] ?? '';
  const pick = (directive: string) => body.match(new RegExp(`${directive} 'self' 'sha256-([^']+)'`))?.[1] ?? '';
  return { script: pick('script-src'), style: pick('style-src') };
}

function actualHashes(page: string) {
  const html = readFileSync(new URL(page, root), 'utf8');
  const between = (tag: string) => {
    const start = html.indexOf(`<${tag}>`);
    const end = html.indexOf(`</${tag}>`, start);
    return start < 0 || end < 0 ? '' : sha256(html.slice(start + tag.length + 2, end));
  };
  return { script: between('script'), style: between('style') };
}

describe('CSP', () => {
  it('los hashes de info.html y privacidad.html coinciden con su contenido actual', () => {
    const config = readFileSync(new URL('next.config.ts', root), 'utf8');
    for (const [page, block] of [
      ['public/info.html', 'infoHtmlCsp'],
      ['public/privacidad.html', 'privacidadHtmlCsp'],
      ['public/condiciones.html', 'condicionesHtmlCsp'],
    ] as const) {
      expect(configuredHashes(config, block), page).toEqual(actualHashes(page));
    }
  });

  it('no hay estilos inline: style-src solo admite self', () => {
    const withInlineStyle = sourceFiles(new URL('src/', root)).filter((file) =>
      /style\s*=\s*(?:\{\{|"|')/.test(readFileSync(file, 'utf8')),
    );
    expect(withInlineStyle).toEqual([]);
  });
});
