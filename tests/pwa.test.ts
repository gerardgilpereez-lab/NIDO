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
});
