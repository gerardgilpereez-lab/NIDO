'use client';

import { useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/**
 * Aviso global cuando el navegador pierde la conexión. No bloquea nada: la compra ya
 * funciona sin conexión y el resto de datos cargados siguen a la vista.
 * En el servidor se asume «en línea» para no romper la hidratación.
 */
export default function ConnectionNotice() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const t = useTranslations('app');
  if (online) return null;
  return <div className="offline-banner" role="status">{t('offlineBanner')}</div>;
}
