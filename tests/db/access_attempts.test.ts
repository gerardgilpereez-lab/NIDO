import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, guest: string, guestOk: string, linker: string;
let ha: string, hb: string;

const mk = (u: string, name: string) => db.asCommit(u, async (q) => (await q('select public.create_household($1) as id', [name])).rows[0].id);
// Llamada DIRECTA al RPC, como haría un atacante con su token (sin pasar por las acciones del servidor).
const guessInvitation = (u: string, code: string) =>
  db.asCommit(u, async (q) => (await q('select public.accept_invitation($1) as r', [code])).rows[0].r as string | null);
const guessLink = (u: string, h: string, code: string) =>
  db.asCommit(u, async (q) => (await q('select public.accept_link_code($1,$2) as r', [h, code])).rows[0].r as string | null);
const count = async (u: string, kind?: string) =>
  Number((await db.admin.query('select count(*)::int n from public.access_attempts where user_id=$1 and ($2::text is null or kind=$2)', [u, kind ?? null])).rows[0].n);

beforeAll(async () => {
  db = await startDb();
  [owner, guest, guestOk, linker] = await Promise.all(['o', 'g', 'k', 'l'].map((n) => db.newUser(`${n}@x.es`, n)));
  ha = await mk(owner, 'Casa A');
  hb = await mk(linker, 'Casa B');
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('límite de intentos de acceso (SEG-04)', () => {
  it('un código inventado devuelve NULL y queda registrado aunque se llame al RPC directamente', async () => {
    expect(await guessInvitation(guest, 'AAAA-BBBB-CCCC')).toBeNull();
    expect(await count(guest, 'invitation')).toBe(1);
  });

  it('bloquea tras 5 fallos (incluso con un código válido) y deja rastro en auditoría', async () => {
    const code = await db.asCommit(owner, async (q) =>
      (await q('select public.create_invitation($1,$2::public.household_role,72,null) as c', [ha, 'viewer'])).rows[0].c);
    for (let i = 0; i < 4; i++) expect(await guessInvitation(guest, `ZZZZ-${i}${i}${i}${i}-QQQQ`)).toBeNull();
    expect(await count(guest, 'invitation')).toBe(5);
    await expect(guessInvitation(guest, code)).rejects.toThrow(/too many attempts/);
    const audit = await db.admin.query("select count(*)::int n from public.audit_events where actor_id=$1 and action='access.failed'", [guest]);
    expect(audit.rows[0].n).toBe(5);
  });

  it('el bloqueo es por usuario: otra persona sigue pudiendo unirse', async () => {
    const code = await db.asCommit(owner, async (q) =>
      (await q('select public.create_invitation($1,$2::public.household_role,72,null) as c', [ha, 'viewer'])).rows[0].c);
    expect(await guessInvitation(guestOk, code)).toBe(ha);
  });

  it('un acierto limpia el contador de ese tipo', async () => {
    const u = await db.newUser('r@x.es', 'r');
    for (let i = 0; i < 3; i++) await guessInvitation(u, 'NOPE-NOPE-NOPE');
    expect(await count(u, 'invitation')).toBe(3);
    const code = await db.asCommit(owner, async (q) =>
      (await q('select public.create_invitation($1,$2::public.household_role,72,null) as c', [ha, 'viewer'])).rows[0].c);
    expect(await guessInvitation(u, code)).toBe(ha);
    expect(await count(u, 'invitation')).toBe(0);
  });

  it('los intentos expiran pasada la ventana de 15 minutos', async () => {
    const u = await db.newUser('w@x.es', 'w');
    for (let i = 0; i < 5; i++) await guessInvitation(u, 'NOPE-NOPE-NOPE');
    await expect(guessInvitation(u, 'NOPE-NOPE-NOPE')).rejects.toThrow(/too many attempts/);
    await db.admin.query("update public.access_attempts set attempted_at = now() - interval '20 minutes' where user_id=$1", [u]);
    expect(await guessInvitation(u, 'NOPE-NOPE-NOPE')).toBeNull();
  });

  it('también frena los códigos de enlace por administrador', async () => {
    const code = await db.asCommit(owner, async (q) =>
      (await q('select public.create_link_code($1) as c', [ha])).rows[0].c);
    for (let i = 0; i < 5; i++) expect(await guessLink(linker, hb, 'AAAA-BBBB-CCCC')).toBeNull();
    await expect(guessLink(linker, hb, code)).rejects.toThrow(/too many attempts/);
    await db.admin.query('delete from public.access_attempts where user_id=$1', [linker]);
    expect(await guessLink(linker, hb, code)).not.toBeNull();
    expect(await count(linker, 'link')).toBe(0);
  });

  it('los usuarios no pueden manipular la tabla ni las funciones internas', async () => {
    await expect(db.as(guest, (q) => q('select * from public.access_attempts'))).rejects.toThrow(/permission denied/i);
    await expect(db.as(guest, (q) => q("select public.note_failed_access('invitation')"))).rejects.toThrow(/permission denied/i);
    await expect(db.as(guest, (q) => q("select public.access_blocked('invitation')"))).rejects.toThrow(/permission denied/i);
  });
});
