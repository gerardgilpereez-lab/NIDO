import { afterEach, expect, it } from 'vitest';
import { isAiEnabled } from '@/lib/ai';

const saved = process.env.ANTHROPIC_API_KEY;
afterEach(() => {
  if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = saved;
});

it('IA desactivada sin clave', () => {
  delete process.env.ANTHROPIC_API_KEY;
  expect(isAiEnabled()).toBe(false);
});
it('IA activada con clave', () => {
  process.env.ANTHROPIC_API_KEY = 'x';
  expect(isAiEnabled()).toBe(true);
});
