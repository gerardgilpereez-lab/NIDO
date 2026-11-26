import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/**
 * Firma del último mensaje de un hogar (id y si está borrado). La usa ChatLive para saber si hay
 * algo nuevo sin volver a pintar el chat entero. RLS (chat_messages_select) limita la consulta
 * a quien puede ver el chat de ese hogar.
 */
export async function GET(req: Request) {
  const household = z.string().uuid().safeParse(new URL(req.url).searchParams.get('household'));
  if (!household.success) return Response.json({ sig: null }, { status: 400 });
  const supabase = await createClient();
  const { data } = await supabase.from('chat_messages').select('id, deleted_at')
    .eq('household_id', household.data).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return Response.json({ sig: data ? `${data.id}:${data.deleted_at ?? ''}` : '' }, { headers: { 'cache-control': 'no-store' } });
}
