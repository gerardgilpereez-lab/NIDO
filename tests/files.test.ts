import { describe, expect, it } from 'vitest';
import { checkUpload, DOCX_MIME, downloadName, sniffMime } from '@/lib/files';

const bytes = (...n: number[]) => new Uint8Array([...n, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
describe('sniffMime', () => {
  it('reconoce formatos permitidos', () => {
    expect(sniffMime(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe('application/pdf');
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
  });
  it('rechaza ejecutables, html y vacíos', () => {
    expect(sniffMime(bytes(0x4d, 0x5a))).toBeNull(); // MZ (.exe)
    expect(sniffMime(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(sniffMime(new Uint8Array())).toBeNull();
  });
});
describe('checkUpload', () => {
  const pdf = bytes(0x25, 0x50, 0x44, 0x46, 0x2d);
  it('usa el tipo real aunque el navegador diga otra cosa', () => expect(checkUpload(pdf, 'text/html', 100)).toBe('application/pdf'));
  it('rechaza tamaño 0 o demasiado grande', () => {
    expect(checkUpload(pdf, 'application/pdf', 0)).toBeNull();
    expect(checkUpload(pdf, 'application/pdf', 10 * 1024 * 1024 + 1)).toBeNull();
  });
  it('un zip solo vale si se declara como docx', () => {
    const zip = bytes(0x50, 0x4b, 0x03, 0x04);
    expect(checkUpload(zip, 'application/zip', 100)).toBeNull();
    expect(checkUpload(zip, DOCX_MIME, 100)).toBe(DOCX_MIME);
  });
});
describe('downloadName', () => {
  it('limpia caracteres peligrosos y pone la extensión real', () => {
    expect(downloadName('../../etc/passwd "x"', 'application/pdf')).toBe('etcpasswd x.pdf');
    expect(downloadName('Contrato <script>', 'image/png')).toBe('Contrato script.png');
    expect(downloadName('   ', 'image/jpeg')).toBe('documento.jpg');
  });
});
