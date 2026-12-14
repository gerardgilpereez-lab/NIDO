import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let a: string, b: string;

beforeAll(async () => {
  db = await startDb();
  [a, b] = await Promise.all(['a', 'b'].map((n) => db.newUser(`${n}@x.es`, n)));
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('borrado de cuenta', () => {
  it('exige sesión', async () => {
    await expect(db.admin.query('select public.delete_my_account()')).rejects.toThrow(/forbidden/);
  });
  it('un propietario con más miembros debe traspasar antes', async () => {
    const h = await db.asCommit(a, async (q) => (await q("select public.create_household('H') as id")).rows[0].id);
    await db.admin.query("insert into public.household_members (household_id, user_id, role) values ($1,$2,'adult')", [h, b]);
    await expect(db.asCommit(a, (q) => q('select public.delete_my_account()'))).rejects.toThrow(/transfer_ownership/);
  });
  it('un miembro se va: anonimizado, sin acceso, sin avisos, documentos ni concesiones', async () => {
    const hid = (await db.admin.query(
      "select household_id from public.household_members where user_id=$1 and status='active' limit 1", [b],
    )).rows[0].household_id as string;

    // Documento y archivo de quien se va, y documento de otra persona que debe sobrevivir.
    const upload = (u: string, h: string, id: string) =>
      db.asCommit(u, (q) => q("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${h}/${id}`]));
    const create = (u: string, h: string, id: string, title: string) =>
      db.asCommit(u, (q) => q('select public.create_document($1,$2,$3,$4,$5,$6,$7,null)', [h, id, title, 'identity', 'application/pdf', 1000, 'household']));
    const docB = crypto.randomUUID();
    const docA = crypto.randomUUID();
    await upload(b, hid, docB); await create(b, hid, docB, 'Documento de quien se va');
    await upload(a, hid, docA); await create(a, hid, docA, 'Documento que se queda');
    const eventB = (await db.asCommit(b, async (q) => (await q(
      "select public.create_event($1,'Evento de quien se va',null,null, now(), now() + interval '1 hour', false, 'household', null, '{}'::uuid[], '{}'::uuid[]) as id",
      [hid],
    )).rows[0].id)) as string;

    // Concesión de salud en la que b era el destinatario (grantee).
    await db.asCommit(a, (q) => q('select public.grant_health_access($1,$2,$3,null,$4)', [hid, b, a, 'view']));

    // Otro hogar ajeno, con su propio documento, que no debe tocarse.
    const c = await db.newUser('otro@x.es', 'otro');
    const hidC = (await db.asCommit(c, async (q) => (await q("select public.create_household('Otra casa') as id")).rows[0].id)) as string;
    const docC = crypto.randomUUID();
    await upload(c, hidC, docC); await create(c, hidC, docC, 'Documento ajeno');

    // Rutas de Storage a borrar (las borra el servidor con la API de Storage): solo las de b y las de hogares
    // que se eliminan con su propietario; nunca las de otras personas.
    const paths = (await db.asCommit(b, (q) => q('select public.my_account_document_paths() as p'))).rows.map((r) => r.p as string);
    expect(paths).toEqual([`${hid}/${docB}`]);
    expect((await db.asCommit(c, (q) => q('select public.my_account_document_paths() as p'))).rows.map((r) => r.p)).toEqual([`${hidC}/${docC}`]);

    await db.admin.query("insert into public.notifications (user_id, household_id, type) select $1, household_id, 'event.updated' from public.household_members where user_id=$1 limit 1", [b]);
    await db.asCommit(b, (q) => q('select public.delete_my_account()'));

    const p = await db.admin.query('select display_name from public.profiles where id=$1', [b]);
    expect(p.rows[0].display_name).toBe('Usuario eliminado');
    const m = await db.admin.query("select status from public.household_members where user_id=$1", [b]);
    expect(m.rows.every((r) => r.status === 'revoked')).toBe(true);
    expect((await db.admin.query('select count(*)::int n from public.notifications where user_id=$1', [b])).rows[0].n).toBe(0);
    const u = await db.admin.query('select email from auth.users where id=$1', [b]);
    expect(u.rows[0].email).toMatch(/eliminado\.invalid$/);

    // Sus documentos desaparecen (los archivos los borra el servidor); los de otras personas siguen intactos.
    expect((await db.admin.query('select count(*)::int n from public.documents where id=$1', [docB])).rows[0].n).toBe(0);
    expect((await db.admin.query('select count(*)::int n from public.documents where id=$1', [docA])).rows[0].n).toBe(1);
    expect((await db.admin.query('select count(*)::int n from storage.objects where name=$1', [`${hid}/${docA}`])).rows[0].n).toBe(1);

    // Concesiones como destinatario: fuera.
    expect((await db.admin.query('select count(*)::int n from public.health_grants where grantee_id=$1', [b])).rows[0].n).toBe(0);

    // La autoría personal se limpia, pero el contenido del hogar se conserva.
    const ev = await db.admin.query('select created_by from public.events where id=$1', [eventB]);
    expect(ev.rows[0].created_by).toBeNull();

    // El hogar y el documento de otra persona no cambian.
    expect((await db.admin.query('select count(*)::int n from public.households where id=$1', [hidC])).rows[0].n).toBe(1);
    expect((await db.admin.query('select count(*)::int n from public.documents where id=$1', [docC])).rows[0].n).toBe(1);
    expect((await db.admin.query('select count(*)::int n from storage.objects where name=$1', [`${hidC}/${docC}`])).rows[0].n).toBe(1);
  });
  it('my_account_document_paths exige sesión y falla igual que el borrado si hay que traspasar', async () => {
    await expect(db.admin.query('select public.my_account_document_paths()')).rejects.toThrow(/forbidden/);
    const h = await db.asCommit(a, async (q) => (await q("select public.create_household('H2') as id")).rows[0].id);
    const d = await db.newUser('d@x.es', 'd');
    await db.admin.query("insert into public.household_members (household_id, user_id, role) values ($1,$2,'adult')", [h, d]);
    await expect(db.asCommit(a, (q) => q('select public.my_account_document_paths()'))).rejects.toThrow(/transfer_ownership/);
  });
  it('un propietario solo elimina su hogar', async () => {
    const c = await db.newUser('c@x.es', 'c');
    const h = await db.asCommit(c, async (q) => (await q("select public.create_household('Solo') as id")).rows[0].id);
    await db.asCommit(c, (q) => q('select public.delete_my_account()'));
    expect((await db.admin.query('select count(*)::int n from public.households where id=$1', [h])).rows[0].n).toBe(0);
  });
});
