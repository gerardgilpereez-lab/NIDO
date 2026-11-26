/**
 * Supabase mínimo para las E2E autenticadas: Auth (email) + PostgREST (tablas y RPC).
 * No es un servidor de producción: solo guarda en memoria lo justo para recorrer
 * registro, invitación, hogar y primera página. Se arranca desde playwright.config.ts.
 */
import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 3101);
const SECRET = 'nido-e2e-jwt-secret-0000000000000000';

const db = {
  users: [],
  profiles: [],
  households: [],
  household_members: [],
  member_permission_overrides: [],
  invitations: [],
  notifications: [],
  tasks: [],
  events: [],
  documents: [],
};
const tokens = new Map();

const now = () => new Date().toISOString();
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwtFor = (userId, email) => {
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({
    aud: 'authenticated',
    role: 'authenticated',
    sub: userId,
    email,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const signature = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
};
const userFor = (id) => db.users.find((u) => u.id === id) ?? null;
const tokenUser = (req) => {
  const auth = req.headers.authorization ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const id = tokens.get(token);
  return id ? userFor(id) : null;
};

function makeUser(email, name) {
  const id = randomUUID();
  const user = {
    id,
    email,
    aud: 'authenticated',
    role: 'authenticated',
    created_at: now(),
    app_metadata: { provider: 'email' },
    user_metadata: { display_name: name ?? 'Persona de prueba', locale: 'es' },
  };
  db.users.push(user);
  db.profiles.push({ id, display_name: name ?? 'Persona de prueba', locale: 'es' });
  const token = jwtFor(id, email);
  tokens.set(token, id);
  return { user, token };
}

function session(user, token) {
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: `refresh-${user.id}`,
    user: { ...user, email_confirmed_at: user.created_at, confirmed_at: user.created_at },
  };
}

function send(res, status, body) {
  const headers = {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  };
  res.writeHead(status, headers);
  // Siempre JSON: PostgREST devuelve los escalares como JSON string ("uuid"), no texto plano.
  res.end(status === 204 ? undefined : JSON.stringify(body ?? null));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function filtersOf(url) {
  const filters = {};
  for (const [key, value] of url.searchParams) {
    if (typeof value === 'string' && value.startsWith('eq.')) filters[key] = value.slice(3);
    // in.(a,b): se guarda como lista y se compara con «uno de».
    if (typeof value === 'string' && value.startsWith('in.(')) filters[key] = value.slice(4, -1).split(',').map((v) => v.replace(/^"|"$/g, ''));
  }
  return filters;
}

function rowsOf(table, url) {
  const filters = filtersOf(url);
  let rows = (db[table] ?? []).filter((row) =>
    Object.entries(filters).every(([key, value]) => (Array.isArray(value) ? value.includes(String(row[key])) : String(row[key]) === value)));
  if (table === 'household_members') {
    rows = rows.map((row) => ({
      ...row,
      households: db.households.find((h) => h.id === row.household_id) ?? null,
      profiles: db.profiles.find((p) => p.id === row.user_id) ?? null,
    }));
  }
  return rows;
}

function rpc(name, body, user) {
  switch (name) {
    case 'set_my_locale': {
      const profile = db.profiles.find((p) => p.id === user?.id);
      if (profile) profile.locale = body.p_locale;
      return null;
    }
    case 'my_push_prefs':
    case 'my_push_quiet':
    case 'my_push_digest':
      return [];
    case 'create_household': {
      const id = randomUUID();
      const slug = String(body.p_name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'hogar';
      db.households.push({ id, name: body.p_name, slug: `${slug}-${db.households.length + 1}`, timezone: 'Europe/Madrid', owner_id: user.id });
      db.household_members.push({
        household_id: id, user_id: user.id, role: 'owner', status: 'active', joined_at: now(),
      });
      return id;
    }
    case 'create_invitation': {
      const code = `${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      db.invitations.push({
        id: randomUUID(), household_id: body.p_household, role: body.p_role, code,
        expires_at: new Date(Date.now() + (body.p_valid_hours ?? 72) * 3600_000).toISOString(),
        member_expires_at: body.p_member_expires_at ?? null, accepted_at: null, revoked_at: null,
      });
      return code;
    }
    case 'accept_invitation': {
      const invite = db.invitations.find((i) => i.code === body.p_code && !i.accepted_at && !i.revoked_at);
      if (!invite) throw new Error('invalid invitation');
      invite.accepted_at = now();
      db.household_members.push({
        household_id: invite.household_id, user_id: user.id, role: invite.role, status: 'active', joined_at: now(),
      });
      return invite.household_id;
    }
    case 'create_task': {
      const id = randomUUID();
      db.tasks.push({
        id, household_id: body.p_household, title: body.p_title, notes: body.p_notes ?? null, status: body.p_assignee ? 'accepted' : 'pending',
        priority: body.p_priority ?? 'normal', due_at: body.p_due ?? null, assignee_id: body.p_assignee ?? null, recurrence: null, routine: false,
        backup_id: null, created_at: now(),
      });
      return id;
    }
    case 'set_task_status': {
      const task = db.tasks.find((k) => k.id === body.p_task);
      if (!task) throw new Error('task not found');
      task.status = body.p_status;
      return null;
    }
    default:
      return [];
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204, '');

  try {
    // --- Auth -------------------------------------------------------------
    if (url.pathname === '/auth/v1/health') return send(res, 200, { status: 'ok' });
    if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.password !== 'password12345' || typeof body.email !== 'string') return send(res, 400, { message: 'Invalid login credentials' });
      // Cada test usa un correo único: el mock crea al usuario la primera vez para no compartir estado.
      const user = db.users.find((u) => u.email === body.email) ?? makeUser(body.email, 'Test User').user;
      const token = jwtFor(user.id, user.email);
      tokens.set(token, user.id);
      return send(res, 200, session(user, token));
    }
    if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.email || !body.password) return send(res, 400, { message: 'Invalid signup' });
      const { user, token } = makeUser(body.email, body.data?.display_name);
      return send(res, 200, session(user, token));
    }
    if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
      const user = tokenUser(req);
      return user ? send(res, 200, user) : send(res, 401, { message: 'Invalid token' });
    }
    if (url.pathname.startsWith('/auth/v1/')) return send(res, 404, { message: 'Not found' });

    // --- PostgREST --------------------------------------------------------
    if (url.pathname.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
      const name = url.pathname.slice('/rest/v1/rpc/'.length);
      const body = await readBody(req);
      return send(res, 200, rpc(name, body, tokenUser(req)));
    }
    if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') {
      const table = url.pathname.slice('/rest/v1/'.length);
      const rows = rowsOf(table, url);
      const wantsObject = (req.headers.accept ?? '').includes('vnd.pgrst.object+json');
      return send(res, 200, wantsObject ? (rows[0] ?? null) : rows);
    }
    return send(res, 404, { message: 'Not found' });
  } catch (error) {
    return send(res, 400, { message: error instanceof Error ? error.message : 'Error' });
  }
});

// Cuentas fijas para los flujos que empiezan con login (las de registro se crean solas).
makeUser('owner@example.test', 'Propietaria');
makeUser('inviter@example.test', 'Invitador');

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock-supabase listening on http://127.0.0.1:${PORT}`);
});
