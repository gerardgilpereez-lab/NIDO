'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { parseEuros } from '@/lib/balances';
import { errorCode } from '@/lib/errors';
import { checkUpload } from '@/lib/files';
import { createClient } from '@/lib/supabase/server';
import { contractSchema, contractUpdateSchema, idSchema, payContractSchema } from '@/lib/validation';

async function back(household: string, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  // Tras cualquier cambio, invalida la caché del navegador: si no, guardar dos veces seguidas
  // algo que vuelve a la misma dirección mostraba la página anterior (datos sin actualizar).
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname: `/hogar/${household}/gastos`, query }, locale });
}


type Supa = Awaited<ReturnType<typeof createClient>>;

/**
 * Adjunto del contrato (póliza, contrato de alquiler…): se guarda en el mismo almacén privado que
 * los documentos, como documento de categoría «finance», sin necesidad de abrir la pestaña de
 * Documentos. Devuelve el id del documento, null si no se envió fichero, o 'bad' si no es válido.
 */
async function uploadAttachment(supabase: Supa, household: string, title: string, fd: FormData): Promise<string | null | 'bad'> {
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = checkUpload(bytes, file.type, file.size);
  if (!mime) return 'bad';
  const id = crypto.randomUUID();
  const path = `${household}/${id}`;
  const up = await supabase.storage.from('documents').upload(path, bytes, { contentType: mime, upsert: false });
  if (up.error) return 'bad';
  const { error } = await supabase.rpc('create_document', {
    p_household: household, p_id: id, p_title: title, p_category: 'finance', p_mime: mime,
    p_size: bytes.length, p_visibility: 'household', p_expires_on: null,
  });
  if (error) { await supabase.storage.from('documents').remove([path]); return 'bad'; }
  return id;
}

/** FormData sin los ficheros, para validar con zod. */
const fields = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));

export async function createContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = contractSchema.safeParse(fields(fd));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const cents = parseEuros(v.amount);
  if (cents === null) return back(v.household, { error: 'invalid' });
  const supabase = await createClient();
  const doc = await uploadAttachment(supabase, v.household, v.name, fd);
  if (doc === 'bad') return back(v.household, { error: 'invalid_file' });
  const { error } = await supabase.rpc('create_contract', {
    p_household: v.household, p_name: v.name, p_category: v.category, p_provider: v.provider || null,
    p_amount_cents: cents, p_frequency: v.frequency, p_renews_on: v.renewsOn,
    p_notice_days: v.noticeDays ?? null, p_document: doc ?? (v.document || null),
  });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_created' });
}

export async function updateContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = contractUpdateSchema.safeParse(fields(fd));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const cents = parseEuros(v.amount);
  if (cents === null) return back(v.household, { error: 'invalid' });
  const supabase = await createClient();
  const doc = await uploadAttachment(supabase, v.household, v.name, fd);
  if (doc === 'bad') return back(v.household, { error: 'invalid_file' });
  const { error } = await supabase.rpc('update_contract', {
    p_contract: v.id, p_name: v.name, p_category: v.category, p_provider: v.provider || null,
    p_amount_cents: cents, p_frequency: v.frequency, p_renews_on: v.renewsOn,
    p_notice_days: v.noticeDays ?? null, p_document: doc ?? (v.document || null),
  });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_updated' });
}

export async function cancelContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = idSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_contract', { p_contract: parsed.data.id });
  if (error) return back(parsed.data.household, { error: errorCode(error.message) });
  return back(parsed.data.household, { info: 'contract_cancelled' });
}

export async function payContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = payContractSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('pay_contract', { p_contract: v.id, p_record_expense: v.recordExpense === 'yes' });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_paid' });
}
