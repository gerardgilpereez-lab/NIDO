import { describe, expect, it } from 'vitest';
import { keepInQueue, parseQueue } from '@/lib/offline-queue';

describe('cola offline de la compra', () => {
  it('lee una cola válida', () => {
    expect(parseQueue('[{"id":"a","checked":true}]')).toEqual([{ id: 'a', checked: true }]);
  });
  it('vacía o ausente da lista vacía', () => {
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue('')).toEqual([]);
  });
  it('un objeto en lugar de un array no rompe la sincronización', () => {
    expect(parseQueue('{"id":"a","checked":true}')).toEqual([]);
    expect(parseQueue('42')).toEqual([]);
    expect(parseQueue('null')).toEqual([]);
  });
  it('JSON corrupto da lista vacía', () => {
    expect(parseQueue('{[')).toEqual([]);
  });
  it('descarta entradas con forma incorrecta y conserva las buenas', () => {
    expect(parseQueue('[{"id":"a","checked":false},null,{"id":1,"checked":true},{"id":"b"},"x"]')).toEqual([{ id: 'a', checked: false }]);
  });
  it('conserva en la cola 401 (sesión caducada) y 5xx, descarta 400/403 y éxitos', () => {
    expect(keepInQueue(401, false)).toBe(true);
    expect(keepInQueue(503, false)).toBe(true);
    expect(keepInQueue(403, false)).toBe(false);
    expect(keepInQueue(400, false)).toBe(false);
    expect(keepInQueue(200, true)).toBe(false);
  });
});
