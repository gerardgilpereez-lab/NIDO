export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const ALLOWED_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', DOCX_MIME] as const;
export type AllowedMime = (typeof ALLOWED_MIMES)[number];

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/** Tipo real según los primeros bytes (no se fía del tipo que declara el navegador ni de la extensión). */
export function sniffMime(b: Uint8Array): AllowedMime | null {
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return DOCX_MIME; // zip; solo se acepta si además se declara como .docx
  return null;
}

export function checkUpload(b: Uint8Array, declaredMime: string, size: number): AllowedMime | null {
  if (size <= 0 || size > MAX_FILE_BYTES || b.length === 0 || b.length > MAX_FILE_BYTES) return null;
  const real = sniffMime(b);
  if (!real) return null;
  if (real === DOCX_MIME && declaredMime !== DOCX_MIME) return null;
  return real;
}

const EXT: Record<AllowedMime, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', [DOCX_MIME]: 'docx' };
/** Nombre de descarga seguro: solo letras, números, espacios y guiones, con la extensión que corresponde al tipo real. */
export function downloadName(title: string, mime: string): string {
  const base = title.normalize('NFKD').replace(/[^\w\s.-]/g, '').replace(/\s+/g, ' ').replace(/^[.\s-]+/, '').trim().slice(0, 80) || 'documento';
  return `${base}.${EXT[mime as AllowedMime] ?? 'bin'}`;
}
