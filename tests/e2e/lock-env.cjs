/**
 * Preload para las E2E: sustituye process.env por un proxy que devuelve siempre el
 * Supabase de pruebas para las variables públicas, aunque Next cargue .env.local
 * después. El fichero real nunca se lee ni se modifica.
 */
const locked = {
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${process.env.MOCK_SUPABASE_PORT ?? 3101}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'e2e-anon-key-0000000000000000',
  NEXT_PUBLIC_SITE_URL: `http://localhost:${process.env.E2E_PORT ?? 3100}`,
};
const keys = new Set(Object.keys(locked));

process.env = new Proxy(process.env, {
  get(target, key) {
    return keys.has(key) ? locked[key] : Reflect.get(target, key);
  },
  set(target, key, value) {
    return keys.has(key) || Reflect.set(target, key, value);
  },
  deleteProperty(target, key) {
    return keys.has(key) || Reflect.deleteProperty(target, key);
  },
  ownKeys(target) {
    return [...new Set([...Reflect.ownKeys(target), ...keys])];
  },
  getOwnPropertyDescriptor(target, key) {
    if (keys.has(key)) return { value: locked[key], writable: true, enumerable: true, configurable: true };
    return Reflect.getOwnPropertyDescriptor(target, key);
  },
});
