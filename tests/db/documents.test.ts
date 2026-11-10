import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string, hidB: string;
let owner: string, adult: string, adult2: string, teen: string, viewer: string, carer: string, stranger: string;
const uid = () => crypto.randomUUID();
const MIME = 'application/pdf';

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const upload = (u: string, h: string, id: string) =>
  db.asCommit(u, (q) => q("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${h}/${id}`]));
const create = (u: string, id: string, o: { vis?: string; mime?: string; size?: number; title?: string; h?: string } = {}) =>
  db.asCommit(u, (q) => q('select public.create_document($1,$2,$3,$4,$5,$6,$7,null)', [o.h ?? hid, id, o.title ?? 'DNI', 'identity', o.mime ?? MIME, o.size ?? 1000, o.vis ?? 'household']));
const full = async (u: string, o: Parameters<typeof create>[2] = {}) => { const id = uid(); await upload(u, o.h ?? hid, id); await create(u, id, o); return id; };
const docs = (u: string, id: string) => db.as(u, async (q) => (await q('select id from public.documents where id=$1', [id])).rows.length);
const exists = async (id: string) => (await db.admin.query('select 1 from storage.objects where name=$1', [`${hid}/${id}`])).rows.length;
const files = (u: string, id: string) => db.as(u, async (q) => (await q('select 1 from storage.objects where name=$1', [`${hid}/${id}`])).rows.length);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, adult2, teen, viewer, carer, stranger] = await Promise.all(['o', 'a', 'b', 't', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  hidB = await db.asCommit(stranger, async (q) => (await q("select public.create_household('Otra') as id")).rows[0].id);
  await join(owner, adult, 'adult'); await join(owner, adult2, 'adult'); await join(owner, teen, 'teen'); await join(owner, viewer, 'viewer');
  await join(owner, carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('documentos', () => {
  it('adultos suben; adolescente, lector, cuidador y extraño no (ni el archivo ni el registro)', async () => {
    await full(adult);
    for (const u of [teen, viewer, carer, stranger]) {
      await expect(upload(u, hid, uid())).rejects.toThrow(/row-level security/);
      await expect(create(u, uid())).rejects.toThrow(/forbidden/);
    }
  });
  it('no se puede subir a la carpeta de otro hogar ni con ruta rara', async () => {
    await expect(upload(adult, hidB, uid())).rejects.toThrow(/row-level security/);
    await expect(db.asCommit(adult, (q) => q("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${hid}/../x`]))).rejects.toThrow(/row-level security/);
    await expect(db.asCommit(adult, (q) => q("insert into storage.objects (bucket_id, name) values ('documents', 'suelto')"))).rejects.toThrow(/row-level security/);
  });
  it('lectura: adultos del hogar sí; el resto no; archivo y registro', async () => {
    const id = await full(owner);
    expect(await docs(adult2, id)).toBe(1); expect(await files(adult2, id)).toBe(1);
    for (const u of [teen, viewer, carer, stranger]) { expect(await docs(u, id)).toBe(0); expect(await files(u, id)).toBe(0); }
  });
  it('privados: solo quien los subió', async () => {
    const id = await full(adult, { vis: 'private' });
    expect(await docs(adult, id)).toBe(1); expect(await files(adult, id)).toBe(1);
    for (const u of [owner, adult2, stranger]) { expect(await docs(u, id)).toBe(0); expect(await files(u, id)).toBe(0); }
  });
  it('un cuidador con permiso explícito de documentos puede verlos y descargarlos', async () => {
    const id = await full(owner);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'documents','view',true)", [hid, carer]));
    expect(await docs(carer, id)).toBe(1);
    expect(await files(carer, id)).toBe(0); // ver no implica descargar
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'documents','download',true)", [hid, carer]));
    expect(await files(carer, id)).toBe(1);
  });
  it('validaciones de tipo, tamaño, texto y ruta', async () => {
    await expect(create(adult, uid(), { mime: 'text/html' })).rejects.toThrow(/invalid file/);
    await expect(create(adult, uid(), { mime: 'application/x-msdownload' })).rejects.toThrow(/invalid file/);
    await expect(create(adult, uid(), { size: 0 })).rejects.toThrow(/invalid file/);
    await expect(create(adult, uid(), { size: 10485761 })).rejects.toThrow(/invalid file/);
    await expect(create(adult, uid(), { title: '  ' })).rejects.toThrow(/invalid text/);
    const id = uid();
    await create(adult, id);
    await expect(create(adult, id)).rejects.toThrow(/duplicate|unique/);
  });
  it('borrado: autor o quien edita; el archivo se elimina solo tras retirar el documento', async () => {
    const id = await full(adult);
    await expect(db.asCommit(adult2, async (q) => q("delete from storage.objects where name=$1", [`${hid}/${id}`]))).resolves.toBeDefined();
    expect(await exists(id)).toBe(1); // el delete previo no tuvo efecto (RLS): el documento sigue activo
    await expect(db.asCommit(teen, (q) => q('select public.delete_document($1)', [id]))).rejects.toThrow(/forbidden/);
    await db.asCommit(adult2, (q) => q('select public.delete_document($1)', [id]));
    expect(await docs(owner, id)).toBe(0);
    expect(await exists(id)).toBe(1); // retirado el registro, el archivo aún no se ha borrado
    await db.asCommit(adult2, (q) => q('delete from storage.objects where name=$1', [`${hid}/${id}`]));
    expect(await exists(id)).toBe(0);
    await expect(db.asCommit(adult, (q) => q('select public.delete_document($1)', [id]))).rejects.toThrow(/forbidden/);
  });
  it('quien no sube ni edita no puede borrar el archivo de un documento retirado', async () => {
    const id = await full(adult);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'documents','view',true)", [hid, carer]));
    await db.asCommit(adult, (q) => q('select public.delete_document($1)', [id]));
    await db.asCommit(carer, (q) => q('delete from storage.objects where name=$1', [`${hid}/${id}`]));
    expect(await exists(id)).toBe(1);
  });
  it('un privado ajeno no lo borra ni el administrador', async () => {
    const id = await full(adult, { vis: 'private' });
    await expect(db.asCommit(owner, (q) => q('select public.delete_document($1)', [id]))).rejects.toThrow(/forbidden/);
  });
  it('subida huérfana: solo quien la hizo la limpia', async () => {
    const id = uid(); await upload(adult, hid, id);
    await db.asCommit(adult2, (q) => q('delete from storage.objects where name=$1', [`${hid}/${id}`]));
    expect(await exists(id)).toBe(1);
    await db.asCommit(adult, (q) => q('delete from storage.objects where name=$1', [`${hid}/${id}`]));
    expect(await exists(id)).toBe(0);
  });
  it('el cliente no escribe la tabla directamente', async () => {
    await expect(db.as(adult, (q) => q("insert into public.documents (id,household_id,title,storage_path,mime,size_bytes) values ($1,$2,'x',$3,'application/pdf',1)", [uid(), hid, `${hid}/${uid()}`]))).rejects.toThrow(/row-level security|check/);
  });
});
