import { NextResponse } from 'next/server';
import { downloadName } from '@/lib/files';
import { createClient } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Descarga: comprueba permisos con la sesión del usuario (RLS) y redirige a una URL firmada de 60 s. */
export async function GET(_req: Request, ctx: { params: Promise<{ locale: string; id: string; doc: string }> }) {
  const { id, doc } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(doc)) return new NextResponse('Not found', { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new NextResponse('Unauthorized', { status: 401 });
  const { data: d } = await supabase.from('documents').select('title, mime, storage_path').eq('id', doc).eq('household_id', id).maybeSingle();
  if (!d) return new NextResponse('Not found', { status: 404 });
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(d.storage_path as string, 60, {
    download: downloadName(d.title as string, d.mime as string),
  });
  if (error || !data) return new NextResponse('Forbidden', { status: 403 });
  const res = NextResponse.redirect(data.signedUrl, 303);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
