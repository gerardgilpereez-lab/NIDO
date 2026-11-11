import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false }, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: parsed.data.endpoint, p_p256dh: parsed.data.keys.p256dh, p_auth: parsed.data.keys.auth,
  });
  return Response.json({ ok: !error }, { status: error ? 403 : 200 });
}

export async function DELETE(req: Request) {
  const parsed = z.object({ endpoint: z.string().url().max(1000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false }, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_push_subscription', { p_endpoint: parsed.data.endpoint });
  return Response.json({ ok: !error });
}
