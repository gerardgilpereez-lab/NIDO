import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Exporta el historial de salud que la persona ya puede ver (RLS aplica). */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response('Unauthorized', { status: 401 });

  const id = new URL(request.url).searchParams.get('household') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Bad request', { status: 400 });

  const { data: items } = await supabase.from('health_items')
    .select('id, kind, title, detail, dose, status').eq('household_id', id).order('title');
  const ids = (items ?? []).map((i) => i.id as string);
  const { data: logs } = ids.length
    ? await supabase.from('medication_logs').select('item_id, dose_date, slot, status, note').in('item_id', ids).order('dose_date', { ascending: false }).limit(2000)
    : { data: [] };

  const titles = new Map((items ?? []).map((i) => [i.id as string, i.title as string]));
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Fecha\tMedicamento\tFranja\tEstado\tNota'];
  for (const l of (logs ?? []) as Array<{ item_id: string; dose_date: string; slot: string; status: string; note: string | null }>) {
    lines.push([l.dose_date, titles.get(l.item_id) ?? l.item_id, l.slot, l.status, l.note].map(cell).join('\t'));
  }

  return new Response(`\uFEFF${lines.join('\r\n')}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="nido-salud-${id.slice(0, 8)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
