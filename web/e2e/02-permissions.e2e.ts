import { expect, test } from '@playwright/test';

import { Api, USERS, tableRow, uiLoginToShell } from './support';

test.describe('Permissões por perfil (permissions.ts / app.routes.ts)', () => {
  test.describe.configure({ mode: 'serial' });

  test('SUPERVISOR não vê nem alcança áreas exclusivas de ADMIN', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    const nav = page.getByRole('navigation');
    for (const label of ['Painel', 'Inspeções', 'Auditoria', 'Modelos', 'Clientes', 'Locais', 'Equipamentos']) {
      await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toHaveCount(0);

    // Navegação interna (shell montado) para /users: guard nega e avisa.
    await page.evaluate(() => {
      history.pushState({}, '', '/users');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByText('Acesso negado.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo usuário' })).toHaveCount(0);
  });

  test('SUPERVISOR em deep link para /users não vê a tela de usuários', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await page.goto('/users');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('table', { name: 'Usuários' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Novo usuário' })).toHaveCount(0);
  });

  test('SUPERVISOR lê clientes/locais mas não escreve; escreve em equipamentos', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await page.getByRole('link', { name: 'Clientes', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Clientes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo cliente' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Locais', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Locais' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo local' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Equipamentos', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Novo equipamento' })).toBeVisible();
  });

  test('ADMIN tem Usuários e escrita em clientes; não acessa a revisão', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Usuários', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Novo usuário' })).toBeVisible();
    await expect(tableRow(page, 'Usuários', USERS.supervisor.email)).toBeVisible();
    await page.getByRole('link', { name: 'Clientes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Novo cliente' })).toBeVisible();

    await page.evaluate(() => {
      history.pushState({}, '', '/inspections/00000000-0000-0000-0000-000000000000/review');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByText('Acesso negado.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Revisão da inspeção' })).toHaveCount(0);
  });

  test('a API também nega (a UI não é a barreira): supervisor 403 em /users', async () => {
    const supervisor = await (await Api.create()).login(USERS.supervisor.email);
    await supervisor.get('/users', 403);
    await supervisor.dispose();
  });
});
