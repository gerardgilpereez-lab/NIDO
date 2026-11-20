'use client';

import { useEffect } from 'react';

/**
 * El service worker da soporte a la compra sin conexión, así que debe estar
 * registrado en toda la app, no solo en el panel o cuando haya claves VAPID
 * (antes se registraba dentro de PushToggle y quien no activaba push se
 * quedaba sin él). La suscripción a push sigue siendo cosa de PushToggle.
 */
export default function RegisterServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin service worker */ });
  }, []);
  return null;
}
