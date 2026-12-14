export type Queued = { id: string; checked: boolean };

/** Lee la cola offline guardada. Tolera datos corruptos: descarta lo que no tenga la forma esperada. */
export function parseQueue(raw: string | null): Queued[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is Queued => !!x && typeof x.id === 'string' && typeof x.checked === 'boolean');
  } catch {
    return [];
  }
}

/** Una respuesta del servidor es definitiva (se descarta de la cola) salvo sesión caducada o fallo temporal. */
export const keepInQueue = (status: number, ok: boolean) => !ok && status !== 403 && status !== 400;
