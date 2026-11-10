import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string, hidB: string;
let owner: string, adult: string, teen: string, viewer: string, carer: string, stranger: string;

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const send = (u: string, body = 'Hola', h?: string) =>
  db.asCommit(u, async (q) => (await q('select public.send_message($1,$2) as id', [h ?? hid, body])).rows[0].id as string);
const read = (u: string, id: string) => db.as(u, async (q) => (await q('select body from public.chat_messages where id=$1', [id])).rows);
const unread = (u: string) => db.as(u, async (q) => (await q('select public.unread_chat_count($1) as n', [hid])).rows[0].n as number);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, teen, viewer, carer, stranger] = await Promise.all(['o', 'a', 't', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  hidB = await db.asCommit(stranger, async (q) => (await q("select public.create_household('Otra') as id")).rows[0].id);
  await join(owner, adult, 'adult'); await join(owner, teen, 'teen'); await join(owner, viewer, 'viewer');
  await join(owner, carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('chat', () => {
  it('adultos y adolescentes escriben; lector, cuidador y extraño no', async () => {
    await send(adult); await send(teen);
    for (const u of [viewer, carer, stranger]) await expect(send(u)).rejects.toThrow(/forbidden/);
    await expect(send(adult, 'x', hidB)).rejects.toThrow(/forbidden/);
  });
  it('lectura: quien tiene permiso de chat; el resto no', async () => {
    const id = await send(adult, 'secreto');
    for (const u of [owner, teen]) expect((await read(u, id)).length).toBe(1);
    for (const u of [viewer, carer, stranger]) expect((await read(u, id)).length).toBe(0);
  });
  it('un cuidador con permiso explícito lee y escribe', async () => {
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'chat','view',true)", [hid, carer]));
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'chat','create',true)", [hid, carer]));
    const id = await send(carer, 'hola desde cuidador');
    expect((await read(adult, id)).length).toBe(1);
  });
  it('validaciones de texto', async () => {
    await expect(send(adult, '   ')).rejects.toThrow(/invalid text/);
    await expect(send(adult, 'x'.repeat(2001))).rejects.toThrow(/invalid text/);
    await send(adult, 'x'.repeat(2000));
  });
  it('límite de ritmo: 30 mensajes por minuto y persona', async () => {
    const spam = await db.newUser('spam@x.es', 'spam');
    await join(owner, spam, 'adult');
    for (let i = 0; i < 30; i++) await send(spam, `m${i}`);
    await expect(send(spam, 'uno más')).rejects.toThrow(/rate limit/);
    await send(adult, 'otro usuario no se ve afectado');
  });
  it('borrar: autor o quien edita; se vacía el texto; el adolescente no borra lo ajeno', async () => {
    const id = await send(adult, 'borrame');
    await expect(db.asCommit(teen, (q) => q('select public.delete_message($1)', [id]))).rejects.toThrow(/forbidden/);
    await db.asCommit(adult, (q) => q('select public.delete_message($1)', [id]));
    expect((await read(owner, id))[0].body).toBe('');
    await expect(db.asCommit(adult, (q) => q('select public.delete_message($1)', [id]))).rejects.toThrow(/forbidden/);
    const own = await send(teen, 'mio');
    await db.asCommit(owner, (q) => q('select public.delete_message($1)', [own])); // adulto con permiso de edición
  });
  it('no leídos: cuenta los de otros, ignora los propios y los borrados; marcar leído lo pone a cero', async () => {
    const reader = await db.newUser('r@x.es', 'r');
    await join(owner, reader, 'adult');
    const before = await unread(reader);
    const m1 = await send(adult, 'a'); await send(owner, 'b'); await send(reader, 'mio');
    expect(await unread(reader)).toBe(before + 2);
    await db.asCommit(adult, (q) => q('select public.delete_message($1)', [m1]));
    expect(await unread(reader)).toBe(before + 1);
    await db.asCommit(reader, (q) => q('select public.mark_chat_read($1)', [hid]));
    expect(await unread(reader)).toBe(0);
    await send(owner, 'nuevo');
    expect(await unread(reader)).toBe(1);
    expect(await unread(viewer)).toBe(0);
    await expect(db.asCommit(viewer, (q) => q('select public.mark_chat_read($1)', [hid]))).rejects.toThrow(/forbidden/);
  });
  it('el cliente no escribe directamente', async () => {
    await expect(db.as(adult, (q) => q("insert into public.chat_messages (household_id,sender_id,body) values ($1,$2,'x')", [hid, adult]))).rejects.toThrow(/row-level security/);
    await db.as(adult, async (q) => expect((await q("update public.chat_messages set body='h'")).rowCount).toBe(0));
  });
});
