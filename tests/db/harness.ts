import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

/** Entorno mínimo que imita a Supabase: roles, esquema auth y auth.uid(). */
const BOOTSTRAP = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid default auth.uid(), created_at timestamptz default now());
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

export type Db = {
  admin: pg.Client;
  /** Ejecuta `fn` como un usuario autenticado concreto (rol `authenticated`, con RLS). Siempre hace rollback. */
  as<T>(userId: string | null, fn: (q: Q) => Promise<T>): Promise<T>;
  /** Igual que `as`, pero confirma los cambios. */
  asCommit<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T>;
  newUser(email: string, name?: string): Promise<string>;
  stop(): Promise<void>;
};
export type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;

/** Puerto libre que da el sistema (un puerto al azar podía chocar con otra suite o un proceso viejo). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

export async function startDb(): Promise<Db> {
  const dir = mkdtempSync(path.join(tmpdir(), 'nido-pg-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: dir, user: 'postgres', password: 'pw', port, persistent: true,
    // UTF8 explícito: en Windows initdb usa WIN1252 y rechaza caracteres como «−» de las migraciones.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {}, onError: () => {},
  });
  await server.initialise();
  await server.start();
  const admin = server.getPgClient();
  await admin.connect();
  await admin.query(BOOTSTRAP);
  for (const f of readdirSync('supabase/migrations').filter((n) => n.endsWith('.sql')).sort()) {
    let sql = readFileSync(path.join('supabase/migrations', f), 'utf8');
    sql = sql.replace('create extension if not exists pgcrypto;', ''); // no necesaria; evita depender de contrib
    await admin.query(sql);
  }

  const run = async <T>(userId: string | null, fn: (q: Q) => Promise<T>, commit: boolean) => {
    const c = server.getPgClient();
    await c.connect();
    try {
      await c.query('begin');
      await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? '']);
      const q: Q = (sql, params) => c.query(sql, params);
      const out = await fn(q);
      await c.query(commit ? 'commit' : 'rollback');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      await c.end();
    }
  };

  return {
    admin,
    as: (u, fn) => run(u, fn, false),
    asCommit: (u, fn) => run(u, fn, true),
    async newUser(email, name) {
      const r = await admin.query(
        'insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id',
        [email, JSON.stringify({ display_name: name ?? email.split('@')[0] })],
      );
      return r.rows[0].id as string;
    },
    async stop() {
      await admin.end().catch(() => {});
      await server.stop();
      // En Windows el borrado puede dar EBUSY unos instantes tras parar Postgres: se reintenta y,
      // si aún falla, se deja la carpeta temporal (no debe tumbar la suite por limpieza).
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 }); } catch { /* limpieza best-effort */ }
    },
  };
}
