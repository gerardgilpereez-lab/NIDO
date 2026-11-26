import { expect, test } from '@playwright/test';

const BASE = 'http://localhost:3100';
const PASSWORD = 'password12345';

async function login(page: import('@playwright/test').Page) {
  const email = `owner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  await page.goto('/es/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/es\/panel/);
}

test.describe('flujos autenticados contra Supabase de pruebas', () => {
  test('compra y salud cargan en un hogar recién creado', async ({ page }) => {
    await login(page);
    await page.getByLabel('Nombre del hogar').fill('Hogar de pruebas');
    await page.getByRole('button', { name: 'Crear hogar' }).click();
    await page.waitForURL(/\/es\/hogar\//);

    await page.getByRole('link', { name: 'Compra', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Compra' })).toBeVisible();
    await page.getByRole('link', { name: 'Salud' }).click();
    await expect(page.getByRole('heading', { name: 'Salud' })).toBeVisible();
    // Los enlaces internos llevan el uuid, pero la barra de direcciones muestra el nombre del hogar.
    await expect(page).toHaveURL(/\/es\/hogar\/hogar-de-pruebas-\d+\/salud$/);
    // Y la dirección con nombre se puede abrir directamente (recarga o enlace compartido).
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Salud' })).toBeVisible();
    await expect(page).toHaveURL(/\/es\/hogar\/hogar-de-pruebas-\d+\/salud$/);
  });

  test('crear el primer hogar desde la bienvenida', async ({ page }) => {
    await login(page);

    await expect(page.getByRole('heading', { name: 'Tu hogar, en marcha en un minuto' })).toBeVisible();
    await page.getByLabel('Nombre del hogar').fill('Casa de prueba');
    await page.getByRole('button', { name: 'Crear hogar' }).click();

    await expect(page).toHaveURL(/\/es\/hogar\/casa-de-prueba-\d+(\/|$)/); // la dirección lleva el nombre del hogar, no el uuid
    await expect(page.getByRole('heading', { name: 'Primeros pasos' })).toBeVisible();
  });

  test('el buscador global está accesible desde la cabecera', async ({ page }) => {
    await login(page);
    await page.locator('.search-link').click();
    await expect(page).toHaveURL(/\/es\/buscar/);
    await page.getByPlaceholder('Escribe para buscar…').fill('coche');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page).toHaveURL(/q=coche/);
  });

  test('crear una invitación y unirse desde otro navegador', async ({ browser, page }) => {
    await login(page);
    await page.getByLabel('Nombre del hogar').fill('Hogar compartido');
    await page.getByRole('button', { name: 'Crear hogar' }).click();
    await expect(page).toHaveURL(/\/es\/hogar\/[a-z0-9-]+/);

    await page.getByRole('link', { name: 'Miembros' }).click();
    await expect(page).toHaveURL(/\/es\/hogar\/[a-z0-9-]+\/miembros/);
    await page.getByText('Invitar a alguien').click();
    await page.getByRole('button', { name: 'Crear código' }).click();
    const code = (await page.locator('.codebox code').textContent())?.trim() ?? '';
    expect(code).toMatch(/^[A-Za-z0-9-]{4,30}$/);

    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(`${BASE}/es/unirse?codigo=${encodeURIComponent(code)}`);
      await expect(guest.getByRole('heading', { name: 'Unirme con un código' })).toBeVisible();
      await guest.locator('#main').getByRole('link', { name: 'Crear cuenta' }).click();

      await guest.getByLabel('Tu nombre').fill('Invitada');
      await guest.getByLabel('Correo electrónico').fill(`guest-${Date.now()}@example.test`);
      await guest.getByLabel('Contraseña').fill(PASSWORD);
      await guest.getByRole('button', { name: 'Crear cuenta' }).click();

      await expect(guest).toHaveURL(/\/es\/unirse\?codigo=/);
      await expect(guest.getByLabel('Código de invitación')).toHaveValue(code);
      await guest.getByRole('button', { name: 'Unirme' }).click();

      await expect(guest).toHaveURL(/\/es\/hogar\/[a-z0-9-]+/);
      await expect(guest.getByText('Te has unido al hogar.')).toBeVisible();

      await page.reload();
      await expect(page.getByText('Invitada')).toBeVisible();
    } finally {
      await guestContext.close();
    }
  });

  test('marcar una tarea como hecha responde al momento y se guarda', async ({ page }) => {
    await login(page);
    await page.getByLabel('Nombre del hogar').fill('Hogar tareas');
    await page.getByRole('button', { name: 'Crear hogar' }).click();
    await page.waitForURL(/\/es\/hogar\//);

    await page.getByRole('link', { name: 'Tareas', exact: true }).click();
    await page.getByText('Nueva tarea', { exact: true }).click();
    await page.locator('#nueva').getByLabel('Título').fill('Sacar la basura');
    await page.getByRole('button', { name: 'Crear tarea' }).click();
    await expect(page.getByText('Sacar la basura')).toBeVisible();

    const tick = page.getByRole('button', { name: 'Completar: Sacar la basura' });
    await tick.click();
    // Tras guardar en el servidor, la tarea sale de «Pendientes».
    await expect(page.getByText('Sacar la basura')).toHaveCount(0);
    await page.goto(page.url().replace(/\/tareas.*$/, '/tareas?ver=todas'));
    await expect(page.getByText('Sacar la basura')).toBeVisible();
  });
});
