// Fase 8 (IA): preparada pero DESACTIVADA. Se activa solo si existe ANTHROPIC_API_KEY
// en el servidor. Sin clave, ninguna función de IA se muestra ni se ejecuta (coste 0).
export function isAiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}
