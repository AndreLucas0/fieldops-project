import { expect, test, type Page } from '@playwright/test';

import {
  Api,
  USERS,
  executeAsTechnician,
  pickMatOption,
  tableRow,
  tomorrowLocalInput,
  uiLoginToShell,
  uniqueSuffix,
} from './support';

/**
 * Fluxo ponta a ponta contra a API real: cadastros -> modelo -> agendamento ->
 * execução do técnico (via API) -> revisão -> cancelamento -> auditoria.
 * Serial: cada teste depende dos registros criados pelos anteriores.
 */
const suffix = uniqueSuffix();
const names = {
  client: `E2E Cliente ${suffix}`,
  site: `E2E Local ${suffix}`,
  equipment: `E2E Equip ${suffix}`,
  qr: `QR-E2E-${suffix}`,
  template: `E2E Modelo ${suffix}`,
  category: `E2E Cat ${suffix}`,
  section: 'Segurança E2E',
  item: `Proteção instalada ${suffix}`,
};

const ctx = {
  templateId: '',
  templateVersionId: '',
  approvedId: '',
  rejectedId: '',
  canceledId: '',
  technicianId: '',
  supervisorId: '',
  clientId: '',
  siteId: '',
  equipmentId: '',
};

let admin: Api;
let supervisor: Api;
let technician: Api;

async function dialogSave(page: Page, buttonName: string | RegExp) {
  await page.getByRole('dialog').getByRole('button', { name: buttonName }).click();
}

function detailStatus(page: Page) {
  return page.locator('.header-status');
}

/** Cria e atribui uma inspeção direto pela API (admin), para os caminhos de rejeição e cancelamento. */
async function createInspectionViaApi(title: string): Promise<string> {
  const inspection = await admin.post(
    '/inspections',
    {
      clientId: ctx.clientId,
      siteId: ctx.siteId,
      equipmentId: ctx.equipmentId,
      templateVersionId: ctx.templateVersionId,
      technicianId: ctx.technicianId,
      supervisorId: ctx.supervisorId,
      title,
      priority: 'MEDIUM',
      scheduledFor: new Date(Date.now() + 3_600_000).toISOString(),
      assignImmediately: true,
    },
    201,
  );
  expect(inspection.status).toBe('ASSIGNED');
  return inspection.id as string;
}

test.describe('Fluxo completo FieldOps (web admin + API real)', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const anonymous = await Api.create();
    admin = await anonymous.login(USERS.admin.email);
    supervisor = await anonymous.login(USERS.supervisor.email);
    technician = await anonymous.login(USERS.technician.email);
    ctx.technicianId = technician.session!.userId;
    ctx.supervisorId = supervisor.session!.userId;
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  test('Cadastros: ADMIN cria cliente e o encontra na busca', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await page.getByRole('link', { name: 'Clientes', exact: true }).click();
    await page.getByRole('button', { name: 'Novo cliente' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Cadastrar cliente' })).toBeVisible();
    await dialog.getByLabel('Nome', { exact: false }).first().fill(names.client);
    await dialogSave(page, 'Salvar cliente');
    await expect(page.getByText('Cliente cadastrado.')).toBeVisible();

    await page.getByLabel('Buscar cliente').fill(names.client);
    await expect(tableRow(page, 'Clientes', names.client)).toBeVisible();
    await expect(tableRow(page, 'Clientes', names.client)).toContainText('Ativo');
  });

  test('Cadastros: local sob o cliente, visível na lista de locais e no atalho do cliente', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await page.getByRole('link', { name: 'Locais', exact: true }).click();
    await page.getByRole('button', { name: 'Novo local' }).click();
    const dialog = page.getByRole('dialog');
    await pickMatOption(dialog, 'Cliente', names.client, page);
    await dialog.getByLabel('Nome do local').fill(names.site);
    await dialog.getByLabel('Cidade').fill('Sorocaba');
    await dialog.getByLabel('Estado').fill('SP');
    await dialogSave(page, 'Salvar local');
    await expect(page.getByText('Local cadastrado.')).toBeVisible();

    await page.getByLabel('Buscar', { exact: true }).fill(names.site);
    const row = tableRow(page, 'Locais', names.site);
    await expect(row).toBeVisible();
    await expect(row).toContainText(names.client);

    // Pelo cliente: a coluna "Locais" leva à lista de locais do cliente.
    await page.getByRole('link', { name: 'Clientes', exact: true }).click();
    await page.getByLabel('Buscar cliente').fill(names.client);
    await tableRow(page, 'Clientes', names.client).getByRole('link', { name: /1 local/ }).click();
    await expect(page).toHaveURL(/\/clients\/[^/]+\/sites$/);
    await expect(tableRow(page, 'Locais', names.site)).toBeVisible();

    // IDs para o restante do fluxo (cadastro confirmado também pela API).
    const clients = await admin.get(`/clients?name=${encodeURIComponent(names.client)}`);
    ctx.clientId = clients.content[0].id;
    const sites = await admin.get(`/clients/${ctx.clientId}/sites`);
    ctx.siteId = sites.content[0].id;
  });

  test('Cadastros: equipamento com QR sob o local, achado por nome, QR e atalho do local', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await page.getByRole('link', { name: 'Equipamentos', exact: true }).click();
    await page.getByRole('button', { name: 'Novo equipamento' }).click();
    const dialog = page.getByRole('dialog');
    await pickMatOption(dialog, /^Local/, new RegExp(names.site), page);
    await dialog.getByLabel('Código QR').fill(names.qr);
    await dialog.getByLabel('Nome do equipamento').fill(names.equipment);
    await dialog.getByLabel('Fabricante').fill('ACME');
    await dialogSave(page, 'Salvar equipamento');
    await expect(page.getByText('Equipamento cadastrado.')).toBeVisible();

    await page.getByLabel('Buscar', { exact: true }).fill(names.equipment);
    const row = tableRow(page, 'Equipamentos', names.equipment);
    await expect(row).toBeVisible();
    await expect(row).toContainText(names.site);

    // Busca por QR.
    await page.getByLabel('Buscar', { exact: true }).fill('');
    await page.getByLabel('Buscar por QR').fill(names.qr);
    await page.getByLabel('Buscar por QR').press('Enter');
    await expect(tableRow(page, 'Equipamentos', names.equipment)).toBeVisible();

    // Diálogo do QR Code.
    await tableRow(page, 'Equipamentos', names.equipment).getByRole('button', { name: 'QR Code' }).click();
    const qrDialog = page.getByRole('dialog');
    await expect(qrDialog.getByRole('heading', { name: 'QR Code do equipamento' })).toBeVisible();
    await expect(qrDialog.getByText(names.qr)).toBeVisible();
    await qrDialog.getByRole('button', { name: 'Fechar' }).click();

    const equipment = await admin.get(`/equipment/by-qr/${encodeURIComponent(names.qr)}`);
    expect(equipment.name).toBe(names.equipment);
    ctx.equipmentId = equipment.id;
    expect(equipment.siteId).toBe(ctx.siteId);
  });

  test('Modelos: cria modelo, adiciona seção e item, vê a prévia e publica', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await page.getByRole('link', { name: 'Modelos', exact: true }).click();
    await page.getByRole('button', { name: 'Novo modelo' }).first().click();
    await page.getByLabel('Título').fill(names.template);
    await page.getByLabel('Categoria').fill(names.category);
    await page.getByRole('button', { name: 'Salvar rascunho' }).click();
    await expect(page).toHaveURL(/\/inspection-templates\/[^/]+\/edit$/);
    ctx.templateId = /inspection-templates\/([^/]+)\/edit/.exec(page.url())![1];

    await page.getByRole('button', { name: 'Nova seção' }).first().click();
    await page.getByRole('dialog').getByLabel('Título').fill(names.section);
    await dialogSave(page, 'Salvar');
    await expect(page.getByText(names.section)).toBeVisible();

    await page.getByRole('button', { name: 'Novo item' }).click();
    const itemDialog = page.getByRole('dialog');
    await pickMatOption(itemDialog, 'Tipo de resposta', 'Conformidade', page);
    await itemDialog.getByLabel('Título / pergunta').fill(names.item);
    await dialogSave(page, 'Salvar');
    await expect(page.getByText(names.item)).toBeVisible();

    await page.getByRole('link', { name: 'Ver prévia' }).click();
    await expect(page).toHaveURL(/\/preview/);
    await expect(page.getByRole('heading', { name: names.item })).toBeVisible();

    await page.getByRole('button', { name: 'Publicar modelo' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publicar', exact: true }).click();
    await expect(page).toHaveURL(/\/versions$/);
    await expect(tableRow(page, 'Versões publicadas do modelo', 'v1')).toBeVisible();
  });

  test('Modelos: lista mostra o modelo ativo com versão; prévia publicada mostra o item', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await page.getByRole('link', { name: 'Modelos', exact: true }).click();
    await page.getByLabel('Categoria').fill(names.category);
    const row = tableRow(page, 'Modelos de inspeção', names.template);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Ativo');
    await row.getByRole('link', { name: 'Ver prévia' }).click();
    await expect(page.getByRole('heading', { name: names.item })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicar modelo' })).toHaveCount(0);

    const versions = await admin.get(`/inspection-templates/${ctx.templateId}/versions`);
    expect(versions.content).toHaveLength(1);
    ctx.templateVersionId = versions.content[0].id;
  });

  test('Agendamento: ADMIN cria inspeção para o equipamento com o modelo publicado, atribuída ao técnico', async ({ page }) => {
    await uiLoginToShell(page, USERS.admin.email);
    await page.getByRole('link', { name: 'Inspeções', exact: true }).click();
    await page.getByRole('button', { name: 'Nova inspeção' }).click();
    await expect(page).toHaveURL(/\/inspections\/new$/);

    await page.getByLabel('Modelo (versão publicada)').selectOption({ label: names.template });
    await page.getByLabel('Cliente').selectOption({ label: names.client });
    await page.getByLabel('Local').selectOption({ label: names.site });
    await page.getByLabel('Equipamento').selectOption({ label: names.equipment });
    await page.locator('#technician').selectOption({ value: ctx.technicianId });
    await page.getByLabel('Supervisor').selectOption({ value: ctx.supervisorId });
    await page.getByLabel('Data e hora previstas').fill(tomorrowLocalInput());
    await page.getByLabel('Prioridade').selectOption('HIGH');
    await page.getByLabel('Instruções ao técnico').fill('Criada pelo teste E2E.');
    await page.getByRole('button', { name: 'Criar e atribuir' }).click();

    await expect(page).toHaveURL(/\/inspections\/[0-9a-f-]{36}$/);
    ctx.approvedId = /inspections\/([0-9a-f-]{36})$/.exec(page.url())![1];
    await expect(page.getByRole('heading', { name: names.template, level: 1 })).toBeVisible();
    await expect(detailStatus(page)).toContainText('Atribuída');
    await expect(page.getByText(names.equipment)).toBeVisible();
    await expect(page.getByText(USERS.technician.name).first()).toBeVisible();
  });

  test('Execução do técnico (via API): baixa, inicia, responde todos os itens e envia', async () => {
    await executeAsTechnician(technician, ctx.approvedId);
    const inspection = await admin.get(`/inspections/${ctx.approvedId}`);
    expect(inspection.status).toBe('SUBMITTED');
  });

  test('Revisão: SUPERVISOR inicia a revisão e aprova (FE-W21)', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await page.goto(`/inspections/${ctx.approvedId}`);
    await expect(detailStatus(page)).toContainText('Enviada');
    await page.getByRole('link', { name: 'Revisar' }).click();
    await expect(page).toHaveURL(new RegExp(`/inspections/${ctx.approvedId}/review$`));
    await expect(page.getByRole('heading', { name: 'Revisão da inspeção' })).toBeVisible();
    await expect(page.getByRole('heading', { name: names.item })).toBeVisible();

    await page.getByRole('button', { name: 'Iniciar revisão' }).click();
    await expect(page.getByRole('button', { name: 'Aprovar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reprovar', exact: true })).toBeDisabled();

    await page.getByRole('button', { name: 'Aprovar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Aprovar', exact: true }).click();
    await expect(page.getByText('Esta inspeção já possui uma decisão registrada.')).toBeVisible();

    await page.goto(`/inspections/${ctx.approvedId}`);
    await expect(detailStatus(page)).toContainText('Aprovada');

    // Lista filtrada pelo cliente criado.
    await page.getByRole('link', { name: 'Inspeções', exact: true }).click();
    await pickMatOption(page, 'Cliente', names.client, page);
    const row = tableRow(page, 'Inspeções', names.template);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Aprovada');
  });

  test('Revisão: rejeição exige motivo e leva a Reprovada', async ({ page }) => {
    ctx.rejectedId = await createInspectionViaApi(`E2E Rejeitar ${suffix}`);
    await executeAsTechnician(technician, ctx.rejectedId);

    await uiLoginToShell(page, USERS.supervisor.email);
    await page.goto(`/inspections/${ctx.rejectedId}/review`);
    await page.getByRole('button', { name: 'Iniciar revisão' }).click();
    const reject = page.getByRole('button', { name: 'Reprovar', exact: true });
    await expect(reject).toBeDisabled();
    await page.getByLabel('MOTIVO / PARECER').fill('Evidências insuficientes no item de proteção.');
    await expect(reject).toBeEnabled();
    await reject.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reprovar', exact: true }).click();
    await expect(page.getByText('Esta inspeção já possui uma decisão registrada.')).toBeVisible();

    await page.goto(`/inspections/${ctx.rejectedId}`);
    await expect(detailStatus(page)).toContainText('Reprovada');
    const inspection = await admin.get(`/inspections/${ctx.rejectedId}`);
    expect(inspection.status).toBe('REJECTED');
  });

  test('Cancelamento (RN-029): API recusa < 10 caracteres; diálogo recusa curto e aceita válido', async ({ page }) => {
    ctx.canceledId = await createInspectionViaApi(`E2E Cancelar ${suffix}`);
    // API: motivo curto (mesmo com espaços ao redor) é rejeitado.
    await admin.post(`/inspections/${ctx.canceledId}/cancel`, { reason: '   curto   ' }, 400);

    await uiLoginToShell(page, USERS.admin.email);
    await page.goto(`/inspections/${ctx.canceledId}`);
    await expect(detailStatus(page)).toContainText('Atribuída');
    await page.getByRole('button', { name: 'Cancelar inspeção' }).click();

    const dialog = page.getByRole('dialog');
    const reason = dialog.getByLabel('Justificativa');
    const confirm = dialog.getByRole('button', { name: 'Cancelar inspeção' });
    await reason.fill('curto');
    await reason.blur();
    await expect(dialog.getByText(/pelo menos 10 caracteres/)).toBeVisible();
    await expect(confirm).toBeDisabled();

    await reason.fill('Cliente desmarcou a visita técnica.');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(detailStatus(page)).toContainText('Cancelada');
    const inspection = await admin.get(`/inspections/${ctx.canceledId}`);
    expect(inspection.status).toBe('CANCELED');
  });

  test('Auditoria (FE-W23): eventos das ações executadas aparecem filtrados por inspeção', async ({ page }) => {
    await uiLoginToShell(page, USERS.supervisor.email);
    await page.getByRole('link', { name: 'Auditoria', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();

    await page.getByRole('textbox', { name: 'ID da inspeção' }).fill(ctx.approvedId);
    await filterAudit(page);
    for (const action of ['INSPECTION_STARTED', 'INSPECTION_SUBMITTED', 'INSPECTION_APPROVED']) {
      await expect(tableRow(page, 'Eventos de auditoria', action)).toBeVisible();
    }

    await page.getByRole('textbox', { name: 'Ação' }).fill('INSPECTION_APPROVED');
    await filterAudit(page);
    const approved = tableRow(page, 'Eventos de auditoria', 'INSPECTION_APPROVED');
    await expect(approved).toHaveCount(1);
    await expect(tableRow(page, 'Eventos de auditoria', 'INSPECTION_STARTED')).toHaveCount(0);

    await approved.getByRole('button', { name: 'Abrir inspeção' }).click();
    await expect(page).toHaveURL(new RegExp(`/inspections/${ctx.approvedId}$`));

    // Rejeição e cancelamento também geram eventos.
    await page.goto('/audit');
    await page.getByRole('textbox', { name: 'ID da inspeção' }).fill(ctx.rejectedId);
    await page.getByRole('textbox', { name: 'Ação' }).fill('INSPECTION_REJECTED');
    await filterAudit(page);
    await expect(tableRow(page, 'Eventos de auditoria', 'INSPECTION_REJECTED')).toHaveCount(1);
    await page.getByRole('textbox', { name: 'ID da inspeção' }).fill(ctx.canceledId);
    await page.getByRole('textbox', { name: 'Ação' }).fill('INSPECTION_CANCELED');
    await filterAudit(page);
    await expect(tableRow(page, 'Eventos de auditoria', 'INSPECTION_CANCELED')).toHaveCount(1);
  });
});

/** Filtra a auditoria e espera a resposta filtrada, para não ler a listagem anterior. */
async function filterAudit(page: import('@playwright/test').Page): Promise<void> {
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/audit-events?') && r.status() === 200),
    page.getByRole('button', { name: 'Filtrar' }).click(),
  ]);
}
