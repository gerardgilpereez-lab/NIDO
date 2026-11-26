import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), list: z.string().uuid(), name: z.string().trim().min(1).max(120), quantity: z.string().trim().max(40).nullable().optional() }),
  z.object({ op: z.literal('delete'), id: z.string().uuid() }),
]);

/**
 * Añadir o quitar un artículo sin pasar por una acción de servidor (que redirige y vuelve a pintar
 * la página entera). Los mismos RPC que las acciones: la seguridad la aplican las funciones SQL.
 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false }, { status: 400 });
  const supabase = await createClient();
  const v = parsed.data;
  const { error } = v.op === 'add'
    ? await supabase.rpc('add_shopping_item', { p_list: v.list, p_name: v.name, p_quantity: v.quantity || null })
    : await supabase.rpc('delete_shopping_item', { p_item: v.id });
  return Response.json({ ok: !error }, { status: error ? 403 : 200 });
}
