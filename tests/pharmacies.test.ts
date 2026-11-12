import { describe, expect, it } from 'vitest';
import {
  currentShift, distanceMeters, dutiesOn, formatDistance, hoursFor, hoursText, isOpenNow, isStale, sortByDistance, weekdayOf,
  type Duty, type Hours,
} from '../src/lib/pharmacies';

// Hora de Madrid: en noviembre es UTC+1, en julio UTC+2.
const madrid = (iso: string) => new Date(iso);

describe('turno de guardia por fecha y hora', () => {
  it('de día entre 9:00 y 22:00', () => {
    expect(currentShift(madrid('2026-11-12T10:00:00+01:00'))).toEqual({ shift: 'day', dutyDay: '2026-11-12' });
    expect(currentShift(madrid('2026-11-12T09:00:00+01:00')).shift).toBe('day');
    expect(currentShift(madrid('2026-11-12T21:59:00+01:00')).shift).toBe('day');
  });
  it('de noche desde las 22:00, del mismo día de guardia', () => {
    expect(currentShift(madrid('2026-11-12T22:00:00+01:00'))).toEqual({ shift: 'night', dutyDay: '2026-11-12' });
    expect(currentShift(madrid('2026-11-12T23:30:00+01:00')).dutyDay).toBe('2026-11-12');
  });
  it('de madrugada sigue la noche del día anterior', () => {
    expect(currentShift(madrid('2026-11-13T02:30:00+01:00'))).toEqual({ shift: 'night', dutyDay: '2026-11-12' });
    expect(currentShift(madrid('2026-11-13T08:59:00+01:00')).dutyDay).toBe('2026-11-12');
  });
  it('usa la hora de Madrid también en verano y en el cambio de mes', () => {
    expect(currentShift(madrid('2026-07-01T00:30:00+02:00'))).toEqual({ shift: 'night', dutyDay: '2026-06-30' });
    // 21:30 UTC del 12 de julio son las 23:30 en Madrid.
    expect(currentShift(new Date('2026-07-12T21:30:00Z'))).toEqual({ shift: 'night', dutyDay: '2026-07-12' });
  });
  it('de madrugada el día cambia de año correctamente', () => {
    expect(currentShift(madrid('2027-01-01T03:00:00+01:00')).dutyDay).toBe('2026-12-31');
  });
});

describe('guardias de un día', () => {
  const d = (from: string, to: string, shift: 'day' | 'night' = 'day'): Duty =>
    ({ id: from + to + shift, pharmacy_id: 'p', shift, date_from: from, date_to: to, note: null, source_url: 'x', last_verified_at: '2026-11-12T00:00:00Z' });
  const all = [d('2026-11-12', '2026-11-12'), d('2026-11-12', '2026-11-12', 'night'), d('2026-11-13', '2026-11-15'), d('2026-11-10', '2026-11-11')];
  it('solo devuelve las que cubren ese día', () => {
    expect(dutiesOn(all, '2026-11-12')).toHaveLength(2);
    expect(dutiesOn(all, '2026-11-14')).toHaveLength(1);
    expect(dutiesOn(all, '2026-11-20')).toHaveLength(0);
  });
  it('incluye los extremos del rango', () => {
    expect(dutiesOn(all, '2026-11-13')).toHaveLength(1);
    expect(dutiesOn(all, '2026-11-15')).toHaveLength(1);
  });
});

describe('abierta ahora', () => {
  const split: Hours = {
    mon: [['09:00', '13:30'], ['16:30', '20:00']], tue: [['09:00', '13:30'], ['16:30', '20:00']],
    wed: [['09:00', '13:30'], ['16:30', '20:00']], thu: [['09:00', '13:30'], ['16:30', '20:00']],
    fri: [['09:00', '13:30'], ['16:30', '20:00']], sat: [['09:00', '13:30']],
  };
  const ph = { hours: split, summer_hours: null, is_24h: false };
  it('abre por la mañana y la tarde, cierra a mediodía y de noche', () => {
    expect(isOpenNow(ph, madrid('2026-11-12T10:00:00+01:00'))).toBe(true); // jueves
    expect(isOpenNow(ph, madrid('2026-11-12T14:00:00+01:00'))).toBe(false);
    expect(isOpenNow(ph, madrid('2026-11-12T17:00:00+01:00'))).toBe(true);
    expect(isOpenNow(ph, madrid('2026-11-12T20:00:00+01:00'))).toBe(false); // la hora de cierre ya no cuenta
    expect(isOpenNow(ph, madrid('2026-11-12T13:29:00+01:00'))).toBe(true);
  });
  it('sábado solo por la mañana y domingo cerrada', () => {
    expect(isOpenNow(ph, madrid('2026-11-14T10:00:00+01:00'))).toBe(true);
    expect(isOpenNow(ph, madrid('2026-11-14T17:00:00+01:00'))).toBe(false);
    expect(isOpenNow(ph, madrid('2026-11-15T10:00:00+01:00'))).toBe(false);
  });
  it('una farmacia de 24 horas siempre está abierta', () => {
    expect(isOpenNow({ hours: {}, summer_hours: null, is_24h: true }, madrid('2026-11-15T03:00:00+01:00'))).toBe(true);
  });
  it('en julio y agosto usa el horario de verano', () => {
    const summer: Hours = { wed: [['09:00', '13:30'], ['17:00', '20:30']] };
    const p = { hours: split, summer_hours: summer, is_24h: false };
    expect(isOpenNow(p, madrid('2026-07-01T16:45:00+02:00'))).toBe(false); // miércoles; en invierno abriría 16:30
    expect(isOpenNow(p, madrid('2026-07-01T20:15:00+02:00'))).toBe(true);
    expect(isOpenNow(p, madrid('2026-11-04T16:45:00+01:00'))).toBe(true);
    expect(hoursFor(p, '2026-08-31')).toBe(summer);
    expect(hoursFor(p, '2026-09-01')).toBe(split);
  });
  it('weekdayOf y hoursText', () => {
    expect(weekdayOf('2026-11-12')).toBe('thu');
    expect(hoursText([['09:00', '13:30'], ['16:30', '20:00']])).toBe('9:00–13:30 · 16:30–20:00');
    expect(hoursText(undefined)).toBeNull();
  });
});

describe('distancia y ordenación', () => {
  const reus = { lat: 41.1561, lng: 1.1069 };
  it('haversine: 0 en el mismo punto y ~111 km por grado de latitud', () => {
    expect(distanceMeters(reus, reus)).toBe(0);
    expect(distanceMeters({ lat: 41, lng: 1 }, { lat: 42, lng: 1 })).toBeCloseTo(111195, -2);
  });
  it('ordena de más cerca a más lejos', () => {
    const items = [
      { id: 'lejos', latitude: 41.20, longitude: 1.15 },
      { id: 'cerca', latitude: 41.157, longitude: 1.107 },
      { id: 'medio', latitude: 41.17, longitude: 1.12 },
    ];
    expect(sortByDistance(items, reus).map((x) => x.id)).toEqual(['cerca', 'medio', 'lejos']);
  });
  it('las que no tienen coordenadas van al final en su orden original', () => {
    const items = [
      { id: 'a', latitude: null, longitude: null },
      { id: 'b', latitude: 41.2, longitude: 1.2 },
      { id: 'c', latitude: null, longitude: null },
      { id: 'd', latitude: 41.157, longitude: 1.107 },
    ];
    const r = sortByDistance(items, reus);
    expect(r.map((x) => x.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(r[2].distance).toBeNull();
  });
  it('formatea metros y kilómetros', () => {
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(1234, 'es')).toBe('1,2 km');
    expect(formatDistance(1234, 'en')).toBe('1.2 km');
  });
});

describe('datos desfasados', () => {
  it('avisa pasados 7 días sin comprobar', () => {
    const now = new Date('2026-11-20T12:00:00Z');
    expect(isStale('2026-11-14T12:00:00Z', now)).toBe(false);
    expect(isStale('2026-11-12T12:00:00Z', now)).toBe(true);
  });
});
