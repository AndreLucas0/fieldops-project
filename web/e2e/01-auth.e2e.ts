import { expect, test } from '@playwright/test';

import { USERS, uiLogin, uiLoginToShell, uiLogout } from './support';

const CREDENTIALS_ERROR = 'E-mail ou senha inválidos.';

test.describe('Autenticação (FE-W01)', () => {
  test.describe.configure({ mode: 'serial' });

  test('ADMIN entra e vê o shell administrativo', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    const summary = page.getByLabel('Usuário conectado');
    await expect(summary).toContainText(USERS.admin.name);
    await expect(summary).toContainText('Administrador');
    await expect(page.getByRole('link', { name: 'Usuários' })).toBeVisible();
  });

  test('SUPERVISOR entra e vê o console de operações', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await expect(page.getByLabel('Usuário conectado')).toContainText('Supervisor');
    await expect(page.getByText('CONSOLE DE OPERAÇÕES')).toBeVisible();
  });

  test('senha errada mostra erro único e mantém no login', async ({ page }) => {
    await uiLogin(page, USERS.admin.email, 'senha-errada-123');
    await expect(page.getByRole('alert')).toHaveText(CREDENTIALS_ERROR);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0);
  });

  test('usuário inativo é recusado (RN-001)', async ({ page }) => {
    await uiLogin(page, USERS.inactive.email);
    await expect(page.getByRole('alert')).toHaveText(CREDENTIALS_ERROR);
    await expect(page).toHaveURL(/\/login/);
    const refreshToken = await page.evaluate(() => sessionStorage.getItem('fieldops.rt'));
    expect(refreshToken).toBeNull();
  });

  test('técnico é bloqueado na web administrativa e fica sem sessão', async ({ page }) => {
    await uiLogin(page, USERS.technician.email);
    await expect(page.getByRole('alert')).toContainText(
      'Seu perfil não tem acesso à área administrativa',
    );
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => sessionStorage.getItem('fieldops.rt'))).toBeNull();
    // Sem sessão: rota protegida volta ao login.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('rota protegida sem sessão redireciona ao login e volta ao destino após entrar', async ({
    page,
  }) => {
    await page.goto('/clients');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fclients/);
    await page.getByLabel('E-mail').fill(USERS.admin.email);
    await page.getByLabel('Senha').fill('FieldOps@2026');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/clients$/);
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
  });

  test('recarregar a página mantém a sessão (refresh + GET /auth/me)', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    const authCalls: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.includes('/auth/')) authCalls.push(`${request.method()} ${url.pathname}`);
    });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByLabel('Usuário conectado')).toContainText(USERS.supervisor.name);
    expect(authCalls.some((call) => /\/auth\/(refresh|me)$/.test(call))).toBe(true);
  });

  test('logout encerra a sessão e bloqueia rotas protegidas', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await uiLogout(page);
    expect(await page.evaluate(() => sessionStorage.getItem('fieldops.rt'))).toBeNull();
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});
