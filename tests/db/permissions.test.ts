import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;     // hogar A
let hidB: string;    // hogar B (otra familia)
let owner: string, admin: string, adult: string, teen: string, viewer: string, carer: string, stranger: string;

/** Crea una invitación como `by` y la acepta como `who`. */
async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const future = () => new Date(Date.now() + 7 * 864e5).toISOString();
const can = (uid: string, module: string, action: string, h = hid) =>
  db.as(uid, async (q) => (await q('select public.has_permission($1, $2, $3) as ok', [h, module, action])).rows[0].ok as boolean);

beforeAll(async () => {
  db = await startDb();
  owner = await db.newUser('owner@x.es', 'Olga');
  admin = await db.newUser('admin@x.es', 'Adri');
  adult = await db.newUser('adult@x.es', 'Aldo');
  teen = await db.newUser('teen@x.es', 'Tina');
  viewer = await db.newUser('viewer@x.es', 'Vera');
  carer = await db.newUser('carer@x.es', 'Carlos');
  stranger = await db.newUser('stranger@x.es', 'Sara');

  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa A') as id")).rows[0].id);
  hidB = await db.asCommit(stranger, async (q) => (await q("select public.create_household('Casa B') as id")).rows[0].id);

  await join(owner, admin, 'administrator');
  await join(admin, adult, 'adult');
  await join(admin, teen, 'teen');
  await join(admin, viewer, 'viewer');
  await join(admin, carer, 'caregiver_guest', future());
}, 120_000);

afterAll(async () => { await db?.stop(); });

describe('aislamiento entre hogares', () => {
  it('un extraño no ve el hogar, sus miembros, auditoría ni invitaciones', async () => {
    await db.as(stranger, async (q) => {
      expect((await q('select * from public.households where id = $1', [hid])).rowCount).toBe(0);
      expect((await q('select * from public.household_members where household_id = $1', [hid])).rowCount).toBe(0);
      expect((await q('select * from public.audit_events where household_id = $1', [hid])).rowCount).toBe(0);
      expect((await q('select * from public.invitations where household_id = $1', [hid])).rowCount).toBe(0);
      expect((await q('select * from public.profiles where id = $1', [owner])).rowCount).toBe(0);
    });
  });
  it('un extraño no puede usar las funciones sobre otro hogar', async () => {
    await expect(db.as(stranger, (q) => q("select public.create_invitation($1, 'adult', 72, null)", [hid]))).rejects.toThrow(/forbidden/);
    await expect(db.as(stranger, (q) => q("select public.add_managed_profile($1, 'X', 'child')", [hid]))).rejects.toThrow(/forbidden/);
    expect(await can(stranger, 'calendar', 'view')).toBe(false);
  });
  it('el usuario anónimo no puede ejecutar funciones', async () => {
    await expect(db.as(null, (q) => q("select public.create_invitation($1, 'adult', 72, null)", [hid]))).rejects.toThrow();
  });
});

describe('el cliente no puede escribir directamente', () => {
  it('no puede insertarse como miembro ni cambiarse el rol', async () => {
    await expect(db.as(stranger, (q) =>
      q("insert into public.household_members (household_id, user_id, role) values ($1, $2, 'owner')", [hid, stranger]),
    )).rejects.toThrow(/row-level security/);
    await db.as(carer, async (q) => {
      const r = await q("update public.household_members set role = 'owner' where user_id = $1", [carer]);
      expect(r.rowCount).toBe(0);
    });
  });
  it('no puede alterar ni borrar la auditoría', async () => {
    await db.as(owner, async (q) => {
      expect((await q("update public.audit_events set action = 'x'")).rowCount).toBe(0);
      expect((await q('delete from public.audit_events')).rowCount).toBe(0);
    });
    await expect(db.as(owner, (q) => q("select public.log_audit($1, 'x', 'y', null)", [hid]))).rejects.toThrow();
  });
  it('no puede crear hogares, invitaciones ni perfiles gestionados por inserción directa', async () => {
    await expect(db.as(owner, (q) => q("insert into public.invitations (household_id, code_hash, role, expires_at) values ($1,'h','adult', now())", [hid]))).rejects.toThrow(/row-level security/);
    await expect(db.as(owner, (q) => q("insert into public.managed_profiles (household_id, name, kind) values ($1,'N','child')", [hid]))).rejects.toThrow(/row-level security/);
  });
});

describe('cuidador invitado', () => {
  it('no ve gastos ni siquiera con permiso extra, ni puede recibir permisos de miembros/ajustes', async () => {
    expect(await can(carer, 'expenses', 'view')).toBe(false);
    await expect(db.as(admin, (q) => q("select public.set_permission_override($1,$2,'expenses','view',true)", [hid, carer]))).rejects.toThrow(/not allowed/);
    await expect(db.as(owner, (q) => q("select public.set_permission_override($1,$2,'members','view',true)", [hid, carer]))).rejects.toThrow(/not allowed/);
  });
  it('no puede modificar permisos, roles, invitar ni revocar', async () => {
    await expect(db.as(carer, (q) => q("select public.set_permission_override($1,$2,'health','view',true)", [hid, carer]))).rejects.toThrow(/forbidden/);
    await expect(db.as(carer, (q) => q("select public.set_member_role($1,$2,'adult')", [hid, carer]))).rejects.toThrow(/forbidden/);
    await expect(db.as(carer, (q) => q("select public.create_invitation($1,'viewer',72,null)", [hid]))).rejects.toThrow(/forbidden/);
    await expect(db.as(carer, (q) => q('select public.revoke_member($1,$2)', [hid, adult]))).rejects.toThrow(/forbidden/);
  });
  it('solo ve su propia fila de miembros, sin invitaciones, auditoría, permisos ajenos ni menores', async () => {
    await db.as(carer, async (q) => {
      const m = await q('select user_id from public.household_members where household_id = $1', [hid]);
      expect(m.rows.map((r) => r.user_id)).toEqual([carer]);
      expect((await q('select * from public.invitations')).rowCount).toBe(0);
      expect((await q('select * from public.audit_events')).rowCount).toBe(0);
      expect((await q('select * from public.managed_profiles')).rowCount).toBe(0);
      const p = await q('select id from public.profiles');
      expect(p.rows.map((r) => r.id)).toEqual([carer]);
    });
  });
  it('defensa en profundidad: aunque exista un permiso extra de gastos, un cuidador sigue sin acceso', async () => {
    const c5 = await db.newUser('c5@x.es');
    await join(admin, c5, 'caregiver_guest', future());
    await db.admin.query(
      "insert into public.member_permission_overrides (household_id, user_id, module, action, allowed) values ($1,$2,'expenses','view',true), ($1,$2,'members','view',true)",
      [hid, c5]);
    expect(await can(c5, 'expenses', 'view')).toBe(false);
    expect(await can(c5, 'members', 'view')).toBe(false);
  });
  it('al convertir a alguien en cuidador se borran sus permisos extra anteriores', async () => {
    const v3 = await db.newUser('v3@x.es');
    await join(admin, v3, 'viewer');
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'expenses','view',true)", [hid, v3]));
    expect(await can(v3, 'expenses', 'view')).toBe(true);
    await db.asCommit(owner, (q) => q('select public.set_member_expiry($1,$2,$3)', [hid, v3, future()]));
    await db.asCommit(owner, (q) => q("select public.set_member_role($1,$2,'caregiver_guest')", [hid, v3]));
    expect(await can(v3, 'expenses', 'view')).toBe(false);
    expect((await db.admin.query('select count(*)::int n from public.member_permission_overrides where user_id = $1', [v3])).rows[0].n).toBe(0);
  });
  it('no puede crear perfiles de menores', async () => {
    await expect(db.as(carer, (q) => q("select public.add_managed_profile($1,'Niño','child')", [hid]))).rejects.toThrow(/forbidden/);
  });
  it('sin permisos por defecto; la salud se concede y se retira de forma explícita y auditada', async () => {
    expect(await can(carer, 'health', 'view')).toBe(false);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'health','view',true)", [hid, carer]));
    expect(await can(carer, 'health', 'view')).toBe(true);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'health','view',null)", [hid, carer]));
    expect(await can(carer, 'health', 'view')).toBe(false);
    const r = await db.admin.query("select count(*)::int n from public.audit_events where action = 'permission.changed'");
    expect(r.rows[0].n).toBeGreaterThanOrEqual(2);
  });
  it('un cuidador exige fecha de caducidad al invitar y al cambiar rol', async () => {
    await expect(db.as(owner, (q) => q("select public.create_invitation($1,'caregiver_guest',72,null)", [hid]))).rejects.toThrow(/expiry/);
    await expect(db.as(owner, (q) => q("select public.set_member_role($1,$2,'caregiver_guest')", [hid, teen]))).rejects.toThrow(/expiry/);
    await expect(db.as(owner, (q) => q('select public.set_member_expiry($1,$2,null)', [hid, carer]))).rejects.toThrow(/expiry/);
  });
  it('al caducar el acceso, se pierde de inmediato todo el acceso', async () => {
    const c2 = await db.newUser('carer2@x.es');
    await join(admin, c2, 'caregiver_guest', future());
    await db.as(c2, async (q) => expect((await q('select * from public.households')).rowCount).toBe(1));
    await db.admin.query("update public.household_members set expires_at = now() - interval '1 minute' where user_id = $1", [c2]);
    await db.as(c2, async (q) => {
      expect((await q('select * from public.households')).rowCount).toBe(0);
      expect((await q('select public.has_permission($1,$2,$3) as ok', [hid, 'calendar', 'view'])).rows[0].ok).toBe(false);
    });
  });
  it('revocar elimina el acceso al instante y quita sus permisos extra', async () => {
    const c3 = await db.newUser('carer3@x.es');
    await join(admin, c3, 'caregiver_guest', future());
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'health','view',true)", [hid, c3]));
    expect(await can(c3, 'health', 'view')).toBe(true);
    await db.asCommit(admin, (q) => q('select public.revoke_member($1,$2)', [hid, c3]));
    expect(await can(c3, 'health', 'view')).toBe(false);
    await db.as(c3, async (q) => expect((await q('select * from public.households')).rowCount).toBe(0));
    expect((await db.admin.query('select count(*)::int n from public.member_permission_overrides where user_id = $1', [c3])).rows[0].n).toBe(0);
  });
});

describe('roles', () => {
  it('adulto: ve gastos y crea menores; no administra miembros', async () => {
    expect(await can(adult, 'expenses', 'view')).toBe(true);
    expect(await can(adult, 'health', 'view')).toBe(false);
    await db.asCommit(adult, (q) => q("select public.add_managed_profile($1,'Leo','child','2018-05-01')", [hid]));
    await expect(db.as(adult, (q) => q("select public.create_invitation($1,'viewer',72,null)", [hid]))).rejects.toThrow(/forbidden/);
    await expect(db.as(adult, (q) => q('select * from public.audit_events').then((r) => { if (r.rowCount) throw new Error('visible'); }))).resolves.toBeUndefined();
  });
  it('adolescente: calendario sí, gastos no, no crea perfiles gestionados, ve a la familia', async () => {
    expect(await can(teen, 'calendar', 'create')).toBe(true);
    expect(await can(teen, 'expenses', 'view')).toBe(false);
    await expect(db.as(teen, (q) => q("select public.add_managed_profile($1,'Z','child')", [hid]))).rejects.toThrow(/forbidden/);
    await db.as(teen, async (q) => expect((await q('select * from public.household_members where household_id = $1', [hid])).rowCount).toBeGreaterThan(3));
  });
  it('solo lectura: ve calendario, no crea', async () => {
    expect(await can(viewer, 'calendar', 'view')).toBe(true);
    expect(await can(viewer, 'calendar', 'create')).toBe(false);
  });
  it('adulto ve perfiles gestionados y los nombres de la familia', async () => {
    await db.as(adult, async (q) => {
      expect((await q('select * from public.managed_profiles where household_id = $1', [hid])).rowCount).toBe(1);
      expect((await q('select * from public.profiles where id = $1', [owner])).rowCount).toBe(1);
    });
  });
  it('un administrador no puede tocar al propietario ni a otros administradores, ni nombrar administradores', async () => {
    await expect(db.as(admin, (q) => q("select public.set_member_role($1,$2,'adult')", [hid, owner]))).rejects.toThrow(/forbidden/);
    await expect(db.as(admin, (q) => q('select public.revoke_member($1,$2)', [hid, owner]))).rejects.toThrow(/forbidden/);
    await expect(db.as(admin, (q) => q("select public.create_invitation($1,'administrator',72,null)", [hid]))).rejects.toThrow(/forbidden/);
    await expect(db.as(admin, (q) => q("select public.set_member_role($1,$2,'administrator')", [hid, adult]))).rejects.toThrow(/forbidden/);
    await expect(db.as(admin, (q) => q("select public.create_invitation($1,'owner',72,null)", [hid]))).rejects.toThrow();
  });
  it('el propietario sí puede nombrar administradores; nadie se cambia el rol a sí mismo', async () => {
    const v2 = await db.newUser('v2@x.es');
    await join(admin, v2, 'viewer');
    await db.asCommit(owner, (q) => q("select public.set_member_role($1,$2,'administrator')", [hid, v2]));
    expect(await can(v2, 'members', 'admin')).toBe(true);
    await expect(db.as(v2, (q) => q("select public.set_member_role($1,$2,'adult')", [hid, v2]))).rejects.toThrow(/forbidden/);
  });
  it('el propietario no puede abandonar el hogar; los demás sí', async () => {
    await expect(db.as(owner, (q) => q('select public.leave_household($1)', [hid]))).rejects.toThrow(/forbidden/);
    const t2 = await db.newUser('t2@x.es');
    await join(admin, t2, 'teen');
    await db.asCommit(t2, (q) => q('select public.leave_household($1)', [hid]));
    expect(await can(t2, 'calendar', 'view')).toBe(false);
  });
  it('un administrador no puede conceder administración de miembros como permiso extra', async () => {
    await expect(db.as(owner, (q) => q("select public.set_permission_override($1,$2,'members','admin',true)", [hid, adult]))).rejects.toThrow(/not delegable/);
  });
});

describe('invitaciones', () => {
  it('el código se guarda solo como hash', async () => {
    const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'viewer',72,null) as c", [hid])).rows[0].c as string);
    const raw = code.replace(/-/g, '');
    const rows = (await db.admin.query('select code_hash from public.invitations')).rows.map((r) => r.code_hash);
    expect(rows).not.toContain(raw);
    expect(rows.some((h: string) => h.includes(raw))).toBe(false);
    expect(code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });
  it('es de un solo uso, acepta el formato con guiones y minúsculas, y no sirve dos veces', async () => {
    const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'viewer',72,null) as c", [hid])).rows[0].c as string);
    const u1 = await db.newUser('u1@x.es'), u2 = await db.newUser('u2@x.es');
    await db.asCommit(u1, (q) => q('select public.accept_invitation($1)', [code.toLowerCase()]));
    expect((await db.as(u2, (q) => q('select public.accept_invitation($1)', [code]))).rows[0].accept_invitation).toBeNull();
  });
  it('rechaza códigos inventados, caducados y revocados con el mismo error', async () => {
    const u = await db.newUser('u3@x.es');
    expect((await db.as(u, (q) => q("select public.accept_invitation('AAAA-BBBB-CCCC')"))).rows[0].accept_invitation).toBeNull();

    const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'viewer',72,null) as c", [hid])).rows[0].c as string);
    await db.admin.query("update public.invitations set expires_at = now() - interval '1 hour' where accepted_at is null and revoked_at is null");
    expect((await db.as(u, (q) => q('select public.accept_invitation($1)', [code]))).rows[0].accept_invitation).toBeNull();

    const code2 = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'viewer',72,null) as c", [hid])).rows[0].c as string);
    const inv = (await db.admin.query('select id from public.invitations where revoked_at is null and accepted_at is null and expires_at > now()')).rows[0].id;
    await db.asCommit(owner, (q) => q('select public.revoke_invitation($1)', [inv]));
    expect((await db.as(u, (q) => q('select public.accept_invitation($1)', [code2]))).rows[0].accept_invitation).toBeNull();
  });
  it('un miembro activo no puede aceptar otra invitación al mismo hogar', async () => {
    const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'adult',72,null) as c", [hid])).rows[0].c as string);
    await expect(db.as(teen, (q) => q('select public.accept_invitation($1)', [code]))).rejects.toThrow(/already member/);
  });
  it('un cuidador que vuelve a ser invitado no conserva permisos extra antiguos', async () => {
    const c = await db.newUser('c4@x.es');
    await join(admin, c, 'caregiver_guest', future());
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'health','view',true)", [hid, c]));
    await db.asCommit(owner, (q) => q('select public.revoke_member($1,$2)', [hid, c]));
    await join(admin, c, 'caregiver_guest', future());
    expect(await can(c, 'health', 'view')).toBe(false);
  });
  it('un administrador no puede ver invitaciones de otro hogar', async () => {
    await db.as(admin, async (q) => expect((await q('select * from public.invitations where household_id = $1', [hidB])).rowCount).toBe(0));
  });
});

describe('auditoría', () => {
  it('registra las acciones clave y solo la ven quienes administran miembros', async () => {
    const acts = (await db.admin.query('select distinct action from public.audit_events')).rows.map((r) => r.action);
    for (const a of ['household.created', 'invitation.created', 'invitation.accepted', 'member.revoked', 'member.role_changed', 'permission.changed', 'managed_profile.created']) {
      expect(acts).toContain(a);
    }
    await db.as(owner, async (q) => expect((await q('select * from public.audit_events where household_id = $1', [hid])).rowCount).toBeGreaterThan(5));
    await db.as(teen, async (q) => expect((await q('select * from public.audit_events')).rowCount).toBe(0));
  });
});
