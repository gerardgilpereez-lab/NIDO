// Genera el SQL de carga a partir de un seed JSON de farmacias (se pega en el editor SQL de Supabase).
// Uso: node scripts/pharmacies-seed.mjs supabase/seed/pharmacies-reus.json > supabase/seed/pharmacies-reus.sql
// Es idempotente: borra lo de esa ciudad y lo vuelve a insertar.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('Falta el archivo JSON'); process.exit(1); }
const seed = JSON.parse(readFileSync(file, 'utf8'));
const q = (v) => (v === undefined || v === null ? 'null' : `'${String(v).replaceAll("'", "''")}'`);
const j = (v) => (v === undefined || v === null ? 'null' : `'${JSON.stringify(v).replaceAll("'", "''")}'::jsonb`);
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function checkHours(name, h) {
  for (const [day, ranges] of Object.entries(h ?? {})) {
    if (!DAYS.includes(day)) throw new Error(`${name}: día no válido «${day}»`);
    for (const [a, b] of ranges) {
      if (!TIME.test(a) || !TIME.test(b) || a >= b) throw new Error(`${name}: tramo no válido ${a}-${b}`);
    }
  }
}

const names = new Set(seed.pharmacies.map((p) => p.name));
const out = ['begin;', `delete from public.pharmacies where city = ${q(seed.city)};`];
for (const p of seed.pharmacies) {
  checkHours(p.name, p.hours); checkHours(p.name, p.summer_hours);
  out.push(
    'insert into public.pharmacies (city, name, address, postal_code, phone, latitude, longitude, is_24h, hours, summer_hours, notes, source_url, last_verified_at) values (' +
    [q(seed.city), q(p.name), q(p.address), q(p.postal_code), q(p.phone), p.latitude ?? 'null', p.longitude ?? 'null',
     p.is_24h ? 'true' : 'false', j(p.hours ?? {}), j(p.summer_hours), q(p.notes), q(p.source_url), q(seed.verified_at)].join(', ') + ');',
  );
}
for (const d of seed.on_duty) {
  if (!names.has(d.pharmacy)) throw new Error(`Guardia de una farmacia desconocida: ${d.pharmacy}`);
  out.push(
    'insert into public.pharmacies_on_duty (pharmacy_id, shift, date_from, date_to, note, source_url, last_verified_at) values (' +
    `(select id from public.pharmacies where city = ${q(seed.city)} and name = ${q(d.pharmacy)}), ${q(d.shift)}, ${q(d.date_from)}, ${q(d.date_to)}, ${q(d.note)}, ${q(seed.sources.duty)}, ${q(seed.verified_at)});`,
  );
}
out.push('commit;');
console.log(out.join('\n'));
