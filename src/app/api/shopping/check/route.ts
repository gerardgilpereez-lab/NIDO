import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({ id: z.string().uuid(), checked: z.boolean() });

/** Sincroniza un artículo marcado sin conexión. La seguridad la aplica la función SQL (permiso «confirmar compra»). */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false }, { status: 400 });
  const supabase = await createClient();
  // Sesión caducada: 401 (el cliente conserva la cola y reintenta); 403 queda para "sin permiso".
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) return Response.json({ ok: false }, { status: 401 });
  const { error } = await supabase.rpc('set_shopping_item_checked', { p_item: parsed.data.id, p_checked: parsed.data.checked });
  return Response.json({ ok: !error }, { status: error ? 403 : 200 });
}
