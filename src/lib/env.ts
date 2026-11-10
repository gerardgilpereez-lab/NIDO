import { z } from 'zod';

const supabaseEnvSchema = z.object({
  url: z.string().url(),
  anonKey: z.string().min(20),
});

/** Lee y valida la configuración de Supabase. Falla con un mensaje claro si falta. */
export function getSupabaseEnv(source: Record<string, string | undefined> = process.env) {
  const parsed = supabaseEnvSchema.safeParse({
    url: source.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: source.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      'Falta configurar Supabase: revisa NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local',
    );
  }
  return parsed.data;
}
