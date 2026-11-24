import { expect, test } from '@playwright/test';

type Vitals = { lcp: number; cls: number };

test('presupuesto de Core Web Vitals en la pantalla de entrada', async ({ page }) => {
  await page.addInitScript(() => {
    const measured = { lcp: 0, cls: 0 };
    (window as unknown as { __vitals: typeof measured }).__vitals = measured;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) measured.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ('hadRecentInput' in entry && !entry.hadRecentInput) measured.cls += (entry as unknown as { value: number }).value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  await page.goto('/es/login');
  await page.waitForTimeout(1500);
  const vitals = await page.evaluate(() => (window as unknown as { __vitals: Vitals }).__vitals);

  expect(vitals.lcp, `LCP ${vitals.lcp} ms`).toBeLessThan(2500);
  expect(vitals.cls, `CLS ${vitals.cls}`).toBeLessThan(0.1);
});
