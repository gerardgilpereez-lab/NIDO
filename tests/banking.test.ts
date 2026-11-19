import { generateKeyPairSync, createVerify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { getBankingEnv, signBankingJwt, signedCents } from '../src/lib/banking/enable-banking';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

describe('Enable Banking', () => {
  it('firma un JWT RS256 válido con kid y caducidad de 1 h', () => {
    const jwt = signBankingJwt({ appId: 'app-1', privateKey }, 1000);
    const [h, p, s] = jwt.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(header).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-1' });
    expect(payload).toEqual({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: 1000, exp: 4600 });
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
  });

  it('acepta la clave con \\n literales (Vercel) y falla con un mensaje claro si falta', () => {
    const env = getBankingEnv({ ENABLE_BANKING_APP_ID: 'a', ENABLE_BANKING_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n') });
    expect(env.privateKey.trim()).toBe(privateKey.trim());
    expect(() => getBankingEnv({})).toThrow(/ENABLE_BANKING_APP_ID/);
  });

  it('calcula el importe con signo en céntimos', () => {
    const base = { transaction_amount: { currency: 'EUR', amount: '12.34' } };
    expect(signedCents({ ...base, credit_debit_indicator: 'CRDT' })).toBe(1234);
    expect(signedCents({ ...base, credit_debit_indicator: 'DBIT' })).toBe(-1234);
  });
});
