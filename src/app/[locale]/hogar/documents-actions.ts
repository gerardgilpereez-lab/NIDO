'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { errorCode } from '@/lib/errors';
import { FEATURES } from '@/lib/features';
import { checkUpload } from '@/lib/files';
import { createClient } from '@/lib/supabase/server';
import { ECON_DOC_CATEGORIES, documentSchema, idSchema } from '@/lib/validation';

async function back(household: string, query: Record<string, string>, to?: string): Promise<never> {
  const locale = await getLocale();
  if (to === 'economia') { revalidatePath('/', 'layout'); return redirect({ href: { pathname: `/hogar/${household}/gastos`, query: { ...query, plan: 'docs' } }, locale }); }
  // Tras cualquier cambio, invalida la caché del navegador: si no, guardar dos veces seguidas
  // algo que vuelve a la misma dirección mostraba la página anterior (datos sin actualizar).
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname: `/hogar/${household}/documentos`, query }, locale });
}

export async function uploadDocument(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const to = fd.get('return') === 'economia' ? 'economia' : undefined;
  const cat = String(fd.get('category') ?? '');
  // Economía puede guardar sus propios papeles (seguros, finanzas, vivienda) aunque el módulo general de Documentos esté oculto.
  if (!FEATURES.documents && !(to && (ECON_DOC_CATEGORIES as readonly string[]).includes(cat))) return back(household, { error: 'forbidden' }, to);
  const parsed = documentSchema.safeParse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')));
  const file = fd.get('file');
  if (!parsed.success || !(file instanceof File)) return back(household, { error: 'invalid' }, to);
  const v = parsed.data;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = checkUpload(bytes, file.type, file.size);
  if (!mime) return back(v.household, { error: 'invalid_file' }, to);

  const supabase = await createClient();
  const id = crypto.randomUUID();
  const path = `${v.household}/${id}`;
  const up = await supabase.storage.from('documents').upload(path, bytes, { contentType: mime, upsert: false });
  if (up.error) return back(v.household, { error: 'forbidden' }, to);

  const { error } = await supabase.rpc('create_document', {
    p_household: v.household, p_id: id, p_title: v.title, p_category: v.category, p_mime: mime,
    p_size: bytes.length, p_visibility: v.visibility, p_expires_on: v.expires ?? null,
  });
  if (error) {
    await supabase.storage.from('documents').remove([path]); // limpia la subida huérfana
    return back(v.household, { error: errorCode(error.message) }, to);
  }
  return back(v.household, { info: 'document_saved' }, to);
}

export async function deleteDocument(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const to = fd.get('return') === 'economia' ? 'economia' : undefined;
  const parsed = idSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' }, to);
  const supabase = await createClient();
  const { data: doc } = await supabase.from('documents').select('storage_path').eq('id', parsed.data.id).maybeSingle();
  const { error } = await supabase.rpc('delete_document', { p_doc: parsed.data.id });
  if (error) return back(parsed.data.household, { error: errorCode(error.message) }, to);
  if (doc?.storage_path) await supabase.storage.from('documents').remove([doc.storage_path as string]);
  return back(parsed.data.household, { info: 'document_deleted' }, to);
}
