import { describe, expect, it } from 'vitest';
import { netBalances, parseEuros, suggestTransfers } from '@/lib/balances';

describe('parseEuros', () => {
  it.each([['12', 1200], ['12,5', 1250], ['12.50', 1250], ['1.234,56', 123456], ['0,99', 99], ['1.000', 100000], [' 5 € ', 500]])('%s', (i, o) => expect(parseEuros(i)).toBe(o));
  it.each(['', 'abc', '0', '-3', '1,234', '12,345', '1..2', '999999999'])('rechaza %s', (i) => expect(parseEuros(i)).toBeNull());
});
describe('saldos', () => {
  const ex = [{ paid_by: 'a', amount_cents: 1000, shares: [{ user_id: 'a', share_cents: 334 }, { user_id: 'b', share_cents: 333 }, { user_id: 'c', share_cents: 333 }] }];
  it('suma cero y refleja deudas', () => {
    const b = netBalances(ex, []);
    expect(b.get('a')).toBe(666); expect(b.get('b')).toBe(-333);
    expect([...b.values()].reduce((x, y) => x + y, 0)).toBe(0);
  });
  it('un pago salda la deuda', () => {
    const b = netBalances(ex, [{ from_user: 'b', to_user: 'a', amount_cents: 333 }]);
    expect(b.get('b')).toBe(0); expect(b.get('a')).toBe(333);
  });
  it('transferencias sugeridas dejan todo a cero', () => {
    const b = netBalances(ex, []);
    const t = suggestTransfers(b);
    expect(t).toEqual([{ from: 'b', to: 'a', cents: 333 }, { from: 'c', to: 'a', cents: 333 }]);
    for (const x of t) { b.set(x.from, b.get(x.from)! + x.cents); b.set(x.to, b.get(x.to)! - x.cents); }
    expect([...b.values()].every((v) => v === 0)).toBe(true);
  });
});
