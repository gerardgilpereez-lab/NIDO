import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string, adult: string, teen: string, carer: string, stranger: string;

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const transfer = (by: string, to: string) =>
  db.asCommit(by, (q) => q('select public.transfer_ownership($1,$2)', [hid, to]));
const role = (u: string) => db.as(u, async (q) =>
  (await q('select role from public.household_members where household_id=$1 and user_id=$2', [hid, u])).rows[0]?.role);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, teen, carer, stranger] = await Promise.all(['o', 'a', 't', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(owner, adult, 'adult'); await join(owner, teen, 'teen');
  await join(owner, carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('transferencia de propiedad', () => {
  it('solo el propietario puede transferir', async () => {
    await expect(transfer(adult, owner)).rejects.toThrow(/forbidden/);
    await expect(transfer(stranger, owner)).rejects.toThrow(/forbidden/);
  });
  it('no a sí mismo ni a adolescentes, cuidadores o extraños', async () => {
    await expect(transfer(owner, owner)).rejects.toThrow(/invalid/);
    for (const u of [teen, carer, stranger]) await expect(transfer(owner, u)).rejects.toThrow(/not allowed/);
    expect(await role(owner)).toBe('owner');
  });
  it('a un adulto: pasa a propietario y el anterior a administrador', async () => {
    await transfer(owner, adult);
    expect(await role(adult)).toBe('owner');
    expect(await role(owner)).toBe('administrator');
    const o = await db.admin.query('select owner_id from public.households where id=$1', [hid]);
    expect(o.rows[0].owner_id).toBe(adult);
    const a = await db.admin.query("select count(*)::int n from public.audit_events where household_id=$1 and action='member.ownership_transferred'", [hid]);
    expect(a.rows[0].n).toBe(1);
  });
  it('el antiguo propietario ya no puede transferir ni es propietario', async () => {
    await expect(transfer(owner, adult)).rejects.toThrow(/forbidden/);
  });
});
