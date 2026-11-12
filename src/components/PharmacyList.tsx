'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { dayKeyOf } from '@/lib/dates';
import {
  PHARMACY_TZ, currentShift, dutiesOn, formatDistance, hoursFor, hoursText, isOpenNow, isStale, sortByDistance, weekdayOf,
  type Duty, type Pharmacy, type Weekday,
} from '@/lib/pharmacies';

const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
type Place = { lat: number; lng: number };
type Phase = 'idle' | 'ask' | 'locating' | 'sorted' | 'denied' | 'unavailable';

/**
 * Lista de farmacias de guardia (día y noche) y del resto con su horario.
 * La ubicación solo se pide al pulsar el botón, se usa en este componente para ordenar y nunca se envía ni se guarda.
 */
export default function PharmacyList({ pharmacies, duties, nowISO }: { pharmacies: Pharmacy[]; duties: Duty[]; nowISO: string }) {
  const t = useTranslations('pharm');
  const locale = useLocale();
  const now = new Date(nowISO);
  const [phase, setPhase] = useState<Phase>('idle');
  const [place, setPlace] = useState<Place | null>(null);

  const { shift: nowShift, dutyDay } = currentShift(now);
  const todays = dutiesOn(duties, dutyDay);
  const byId = new Map(pharmacies.map((p) => [p.id, p]));
  const dutyIds = new Set(todays.map((d) => d.pharmacy_id));
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: PHARMACY_TZ });
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: PHARMACY_TZ });

  const ask = () => setPhase('ask');
  const locate = () => {
    if (!('geolocation' in navigator)) { setPhase('unavailable'); return; }
    setPhase('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setPlace({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setPhase('sorted'); },
      (err) => setPhase(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 0 },
    );
  };
  const clear = () => { setPlace(null); setPhase('idle'); };

  const order = <T extends { latitude: number | null; longitude: number | null }>(items: T[]) =>
    place ? sortByDistance(items, place) : items.map((i) => ({ ...i, distance: null as number | null }));

  const lastCheck = pharmacies.reduce<string | null>((acc, p) => (acc === null || p.last_verified_at > acc ? p.last_verified_at : acc), null);

  if (pharmacies.length === 0) return <p>{t('noData')}</p>;

  const card = (p: Pharmacy & { distance: number | null }, note?: string | null) => {
    const day = dayKeyOf(now, PHARMACY_TZ);
    const open = isOpenNow(p, now);
    const hours = hoursFor(p, day);
    const hasSummer = !!p.summer_hours;
    return (
      <li key={p.id}>
        <div>
          <strong>{p.name}</strong>{' '}
          {p.is_24h && <span className="badge">{t('open24')}</span>}
          {open ? <span className="badge pharm-open">{t('openNow')}</span> : <span className="badge pharm-closed">{t('closedNow')}</span>}
        </div>
        <small>
          {p.address}{p.postal_code ? `, ${p.postal_code}` : ''}
          {p.distance != null && <> · <strong>{t('away', { distance: formatDistance(p.distance, locale) })}</strong></>}
          {place && p.distance == null && <> · {t('noDistance')}</>}
        </small>
        {note && <small className="warn"> {note}</small>}
        {p.phone && <div><a href={`tel:${p.phone}`}>{t('call')} {p.phone}</a></div>}
        {!p.is_24h && (
          <details>
            <summary>{t('hours')}</summary>
            <ul className="pharm-hours">
              {WEEK.map((w) => (
                <li key={w} aria-current={w === weekdayOf(day) ? 'date' : undefined}>
                  <span>{t(`day.${w}`)}</span> {hoursText(hours[w]) ?? t('closed')}
                </li>
              ))}
            </ul>
            {hasSummer && <small>{t('summerHours')}</small>}
            {p.notes && <small>{p.notes}</small>}
          </details>
        )}
        <small><a href={p.source_url} target="_blank" rel="noopener noreferrer">{t('source')}</a></small>
      </li>
    );
  };

  const dayIds = new Set(todays.filter((d) => d.shift === 'day').map((d) => d.pharmacy_id));
  const shiftBlock = (shift: 'day' | 'night') => {
    const rows = todays.filter((d) => d.shift === shift).map((d) => ({ d, p: byId.get(d.pharmacy_id) })).filter((x): x is { d: Duty; p: Pharmacy } => !!x.p);
    const sorted = order(rows.map((r) => ({ ...r.p, note: r.d.note })));
    return (
      <section key={shift}>
        <h2>
          {t(shift === 'day' ? 'dayShift' : 'nightShift')}{' '}
          {nowShift === shift && <span className="badge">{t('nowShift')}</span>}
        </h2>
        {sorted.length === 0 ? <p><small>{t('noDuty')}</small></p> : (
          <ul className="list">{sorted.map((p) => (
            shift === 'night' && dayIds.has(p.id)
              ? <li key={p.id}><strong>{p.name}</strong> <small>{t('sameAsDay')}</small></li>
              : card(p, p.note)
          ))}</ul>
        )}
      </section>
    );
  };

  const others = order(pharmacies.filter((p) => !dutyIds.has(p.id)));

  return (
    <>
      <p>
        <strong>{t('verified', { date: lastCheck ? stamp.format(new Date(lastCheck)) : '—' })}</strong>
        {lastCheck && isStale(lastCheck, now) && <span role="alert" className="warn"> ⚠ {t('stale')}</span>}
      </p>
      <p><small>{t('pilot')} {t('checkPhone')}</small></p>

      <div className="pharm-near">
        {phase === 'idle' || phase === 'denied' || phase === 'unavailable'
          ? <button type="button" onClick={ask}>{t('nearBtn')}</button> : null}
        {phase === 'ask' && (
          <div role="dialog" aria-label={t('nearTitle')} className="pharm-ask">
            <strong>{t('nearTitle')}</strong>
            <p>{t('nearText')}</p>
            <button type="button" onClick={locate}>{t('nearGo')}</button>{' '}
            <button type="button" className="link" onClick={() => setPhase('idle')}>{t('nearCancel')}</button>
          </div>
        )}
        {phase === 'locating' && <p role="status">{t('locating')}</p>}
        {phase === 'sorted' && <p role="status">{t('sortedBy')} <button type="button" className="link" onClick={clear}>{t('clearSort')}</button></p>}
        {phase === 'denied' && <p role="status">{t('denied')}</p>}
        {phase === 'unavailable' && <p role="status">{t('unavailable')}</p>}
      </div>

      <h2>{t('dutyDay', { date: dateFmt.format(new Date(`${dutyDay}T12:00:00Z`)) })}</h2>
      {shiftBlock('day')}
      {shiftBlock('night')}

      <h2>{t('others')}</h2>
      <ul className="list">{others.map((p) => card(p))}</ul>

      <h2>{t('otherTitle')}</h2>
      <p>{t('otherText')}</p>
      <ul className="list">
        <li><a href="https://www.farmaceuticos.com/farmacias-de-guardia/" target="_blank" rel="noopener noreferrer">{t('otherLink')}</a></li>
        <li><a href="https://www.coft.cat/font/gpobles.php?CODI=20" target="_blank" rel="noopener noreferrer">{t('otherCamp')}</a></li>
      </ul>
    </>
  );
}
