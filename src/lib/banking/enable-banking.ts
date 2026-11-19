import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Cliente mínimo de Enable Banking (Open Banking, solo lectura de cuentas).
 * Solo se usa en el servidor: la clave privada nunca llega al navegador.
 * Docs: https://enablebanking.com/docs/api/reference/
 */

const API_BASE = 'https://api.enablebanking.com';
/** Los tokens duran como mucho 24 h; usamos 1 h. */
const JWT_TTL_SECONDS = 3600;

export type BankingEnv = { appId: string; privateKey: string };

/**
 * Lee la configuración: ENABLE_BANKING_APP_ID y la clave privada, bien en
 * ENABLE_BANKING_PRIVATE_KEY (contenido PEM; en Vercel, con \n literales) o bien
 * en ENABLE_BANKING_KEY_PATH (ruta a un .pem, solo para desarrollo local).
 */
export function getBankingEnv(source: Record<string, string | undefined> = process.env): BankingEnv {
  const appId = source.ENABLE_BANKING_APP_ID?.trim();
  let privateKey = source.ENABLE_BANKING_PRIVATE_KEY?.trim();
  if (!privateKey && source.ENABLE_BANKING_KEY_PATH) {
    privateKey = readFileSync(source.ENABLE_BANKING_KEY_PATH, 'utf8');
  }
  if (!appId || !privateKey) {
    throw new Error(
      'Falta configurar la conexión bancaria: revisa ENABLE_BANKING_APP_ID y ENABLE_BANKING_PRIVATE_KEY (o ENABLE_BANKING_KEY_PATH)',
    );
  }
  return { appId, privateKey: privateKey.replace(/\\n/g, '\n') };
}

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Genera el JWT RS256 que autoriza cada llamada a la API. */
export function signBankingJwt(env: BankingEnv, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = b64url({ typ: 'JWT', alg: 'RS256', kid: env.appId });
  const payload = b64url({
    iss: 'enablebanking.com',
    aud: 'api.enablebanking.com',
    iat: nowSeconds,
    exp: nowSeconds + JWT_TTL_SECONDS,
  });
  const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(env.privateKey).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

export type Bank = { name: string; country: string; logo?: string; maximum_consent_validity?: number };
export type BankAccount = { uid: string; name?: string; currency?: string; account_id?: { iban?: string } };
export type BankBalance = {
  balance_type: string;
  balance_amount: { currency: string; amount: string };
  reference_date?: string;
};
export type BankTransaction = {
  entry_reference?: string;
  transaction_id?: string;
  transaction_amount: { currency: string; amount: string };
  credit_debit_indicator: 'CRDT' | 'DBIT';
  booking_date?: string;
  value_date?: string;
  status?: string;
  remittance_information?: string[];
  creditor?: { name?: string };
  debtor?: { name?: string };
};

async function call<T>(env: BankingEnv, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${signBankingJwt(env)}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    // No se registra el cuerpo completo: puede contener datos bancarios.
    throw new Error(`Enable Banking ${path.split('?')[0]} respondió ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function listBanks(env: BankingEnv, country: string): Promise<Bank[]> {
  const data = await call<{ aspsps: Bank[] }>(env, `/aspsps?country=${encodeURIComponent(country)}&service=AIS`);
  return data.aspsps;
}

/** Empieza la autorización: devuelve la URL del banco a la que hay que enviar al usuario. */
export async function startAuth(
  env: BankingEnv,
  p: { bankName: string; country: string; redirectUrl: string; state: string; validUntil: Date },
): Promise<{ url: string; authorization_id: string }> {
  return call(env, '/auth', {
    method: 'POST',
    body: JSON.stringify({
      access: { valid_until: p.validUntil.toISOString() },
      aspsp: { name: p.bankName, country: p.country },
      state: p.state,
      redirect_url: p.redirectUrl,
      psu_type: 'personal',
    }),
  });
}

/** Cambia el código recibido en la redirección por una sesión con sus cuentas. */
export async function createSession(
  env: BankingEnv,
  code: string,
): Promise<{ session_id: string; accounts: BankAccount[] }> {
  return call(env, '/sessions', { method: 'POST', body: JSON.stringify({ code }) });
}

export async function getBalances(env: BankingEnv, accountUid: string): Promise<BankBalance[]> {
  const data = await call<{ balances: BankBalance[] }>(env, `/accounts/${accountUid}/balances`);
  return data.balances;
}

/** Descarga todos los movimientos desde una fecha, siguiendo la paginación. */
export async function getTransactions(env: BankingEnv, accountUid: string, dateFrom: string): Promise<BankTransaction[]> {
  const all: BankTransaction[] = [];
  let key: string | undefined;
  for (let page = 0; page < 20; page++) {
    const qs = new URLSearchParams({ date_from: dateFrom });
    if (key) qs.set('continuation_key', key);
    const data = await call<{ transactions: BankTransaction[]; continuation_key?: string }>(
      env,
      `/accounts/${accountUid}/transactions?${qs}`,
    );
    all.push(...data.transactions);
    key = data.continuation_key;
    if (!key) break;
  }
  return all;
}

/** Importe con signo en céntimos: positivo si entra dinero, negativo si sale. */
export function signedCents(t: BankTransaction): number {
  const cents = Math.round(Number(t.transaction_amount.amount) * 100);
  return t.credit_debit_indicator === 'DBIT' ? -cents : cents;
}
