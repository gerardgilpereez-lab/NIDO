import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('service worker y compra sin conexión', () => {
  it('se registra en el layout de toda la app', () => {
    const layout = read('src/app/[locale]/layout.tsx');
    expect(layout).toContain('RegisterServiceWorker');
    expect(read('src/components/RegisterServiceWorker.tsx')).toContain("navigator.serviceWorker.register('/sw.js')");
  });

  it('PushToggle solo espera al registro global', () => {
    const toggle = read('src/components/PushToggle.tsx');
    expect(toggle).toContain('navigator.serviceWorker.ready');
    expect(toggle).not.toContain(".register('/sw.js')");
  });

  it('cerrar sesión o borrar la cuenta limpia también la caché offline', () => {
    const clear = read('src/components/ClearOfflineQueue.tsx');
    expect(clear).toContain('caches.keys()');
    expect(clear).toContain("key.startsWith('nido-offline-')");
    expect(clear).toContain('caches.delete(key)');
  });

  it('la página sin conexión se precarga y se sirve al fallar una navegación', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("const OFFLINE = '/offline.html'");
    expect(sw).toContain('c.add(u).catch(() => undefined)');
    expect(sw).toContain('fetch(req).catch(() => offline())');
    expect(read('public/offline.html')).toContain('data-lang="es"');
    expect(read('public/offline.js')).toContain("window.addEventListener('online'");
  });

  it('avisa en toda la app cuando no hay conexión', () => {
    expect(read('src/app/[locale]/layout.tsx')).toContain('ConnectionNotice');
    expect(read('src/components/ConnectionNotice.tsx')).toContain("window.addEventListener('offline'");
  });
});
