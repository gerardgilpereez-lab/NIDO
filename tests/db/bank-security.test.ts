import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string;

beforeAll(async () => {
  db = await startDb();
  owner = await db.newUser('o@x.es', 'o');
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('banca: escrituras solo desde el servidor (0053)', () => {
  const calls: Array<[string, string, unknown[]]> = [
    ['bank_start', 'select public.bank_start($1, $2, $3, $4)', ['00000000-0000-0000-0000-000000000000', 'BBVA', 'ES', null]],
    ['bank_link', 'select public.bank_link($1, $2, $3::jsonb)', ['00000000-0000-0000-0000-000000000000', 'ref', '[]']],
    ['bank_sync_account', 'select public.bank_sync_account($1, $2, $3::jsonb)', ['00000000-0000-0000-0000-000000000000', 0, '[]']],
    ['bank_disconnect', 'select public.bank_disconnect($1)', ['00000000-0000-0000-0000-000000000000']],
  ];
  for (const [name, sql, params] of calls) {
    it(`un propietario autenticado no puede ejecutar ${name}`, async () => {
      await expect(db.asCommit(owner, (q) => q(sql, params))).rejects.toThrow(/permission denied/i);
    });
  }
  it('service_role conserva el permiso de ejecución', async () => {
    const r = await db.admin.query(
      "select has_function_privilege('service_role', 'public.bank_disconnect(uuid)', 'execute') as ok, has_function_privilege('authenticated', 'public.bank_disconnect(uuid)', 'execute') as auth");
    expect(r.rows[0]).toEqual({ ok: true, auth: false });
  });
});

describe('chat: un mensaje borrado no conserva su contenido (la búsqueda no puede mostrarlo)', () => {
  it('delete_message vacía el cuerpo y marca deleted_at', async () => {
    const id = await db.asCommit(owner, async (q) => (await q('select public.send_message($1, $2) as id', [hid, 'secreto-buscable'])).rows[0].id as string);
    await db.asCommit(owner, (q) => q('select public.delete_message($1)', [id]));
    const found = await db.as(owner, async (q) => (await q("select 1 from public.chat_messages where body ilike '%secreto%'")).rows);
    expect(found).toHaveLength(0);
    const row = await db.as(owner, async (q) => (await q('select body, deleted_at from public.chat_messages where id = $1', [id])).rows[0]);
    expect(row.body).toBe('');
    expect(row.deleted_at).not.toBeNull();
  });
});
