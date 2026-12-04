import { expect, request as pwRequest, type APIRequestContext, type Locator, type Page } from '@playwright/test';

export const PASSWORD = 'FieldOps@2026';
export const API_URL = (process.env['E2E_API_URL'] ?? 'http://localhost:8090/api/v1').replace(/\/$/, '');

export const USERS = {
  admin: { email: 'admin@fieldops.local', role: 'ADMIN', name: 'Ana Administradora' },
  supervisor: { email: 'supervisor@fieldops.local', role: 'SUPERVISOR', name: 'Marina Supervisora' },
  technician: { email: 'tecnico@fieldops.local', role: 'TECHNICIAN', name: 'Carlos Técnico' },
  inactive: { email: 'inativo@fieldops.local', role: 'TECHNICIAN', name: 'Ex-Técnico Desligado' },
} as const;

/** Sufixo único por execução, para não colidir com registros de rodadas anteriores. */
export function uniqueSuffix(): string {
  return String(Date.now());
}

/** Login pela tela FE-W01 (sessão guardada só na aba — sessionStorage + memória). */
export async function uiLogin(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Login que deve levar ao shell administrativo (/dashboard). */
export async function uiLoginToShell(page: Page, email: string): Promise<void> {
  await uiLogin(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

export async function uiLogout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Linha de uma tabela do `app-data-table` (aria-label = `tableName`) que contém `text`. */
export function tableRow(page: Page, tableName: string, text: string | RegExp) {
  return page.getByRole('table', { name: tableName }).getByRole('row').filter({ hasText: text });
}

/** Abre um mat-select pelo nome acessível e escolhe a opção. */
export async function pickMatOption(
  scope: Page | Locator,
  comboboxName: string | RegExp,
  optionName: string | RegExp,
  page: Page,
): Promise<void> {
  await scope.getByRole('combobox', { name: comboboxName }).click();
  await page.getByRole('option', { name: optionName }).click();
}

export interface ApiSession {
  token: string;
  userId: string;
  role: string;
}

/** Cliente HTTP contra a API real (mesmos contratos do backend/scripts/smoke-release.mjs). */
export class Api {
  private constructor(
    readonly ctx: APIRequestContext,
    readonly session: ApiSession | null,
  ) {}

  static async create(): Promise<Api> {
    return new Api(await pwRequest.newContext(), null);
  }

  async login(email: string): Promise<Api> {
    const response = await this.ctx.post(`${API_URL}/auth/login`, {
      data: { email, password: PASSWORD },
    });
    expect(response.status(), `login ${email}`).toBe(200);
    const body = await response.json();
    return new Api(this.ctx, { token: body.accessToken, userId: body.user.id, role: body.user.role });
  }

  private headers(): Record<string, string> {
    return this.session ? { Authorization: `Bearer ${this.session.token}` } : {};
  }

  async get<T = any>(path: string, status = 200): Promise<T> {
    const response = await this.ctx.get(`${API_URL}${path}`, { headers: this.headers() });
    expect(response.status(), `GET ${path}`).toBe(status);
    return (await response.json()) as T;
  }

  async post<T = any>(path: string, data?: unknown, status = 200): Promise<T> {
    const response = await this.ctx.post(`${API_URL}${path}`, {
      headers: this.headers(),
      data,
    });
    expect(response.status(), `POST ${path} -> ${await response.text()}`).toBe(status);
    return (await response.json().catch(() => null)) as T;
  }

  async dispose(): Promise<void> {
    await this.ctx.dispose();
  }
}

/** Entrada de datetime-local (`YYYY-MM-DDTHH:mm`, horário local) para amanhã às 10h. */
export function tomorrowLocalInput(): string {
  const date = new Date(Date.now() + 24 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T10:00`;
}

/**
 * Execução do técnico (não existe na web): login do técnico, download, início,
 * resposta de todos os itens e envio — via `POST /mobile/sync/push`, como no smoke-release.
 * Deixa a inspeção em SUBMITTED.
 */
export async function executeAsTechnician(technician: Api, inspectionId: string): Promise<void> {
  const mobilePath = `/mobile/inspections/${inspectionId}`;
  const downloaded = await technician.get(mobilePath);
  expect(downloaded.status).toBe('ASSIGNED');
  expect(downloaded.items.length).toBeGreaterThan(0);

  const deviceId = crypto.randomUUID();
  const capturedAt = new Date().toISOString();
  const location = { latitude: -23.5, longitude: -47.4, accuracyMeters: 10, capturedAt };
  const operation = (entityType: string, entityId: string, payload: unknown) => ({
    operationId: crypto.randomUUID(),
    entityType,
    entityId,
    operationType: 'UPSERT',
    payload,
  });
  const push = async (operations: unknown[]) => {
    const result = await technician.post('/mobile/sync/push', { deviceId, operations });
    expect(result.results.map((entry: { status: string }) => entry.status)).toEqual(
      operations.map(() => 'APPLIED'),
    );
  };

  await push([
    operation('INSPECTION', inspectionId, {
      status: 'IN_PROGRESS',
      startedAtDevice: capturedAt,
      location,
    }),
    ...downloaded.items.map((item: { id: string }) =>
      operation('INSPECTION_RESPONSE', item.id, {
        inspectionId,
        conformity: 'CONFORMING',
        observation: null,
      }),
    ),
  ]);
  await push([
    operation('INSPECTION', inspectionId, {
      status: 'SUBMITTED',
      completedAtDevice: capturedAt,
      location,
    }),
  ]);
}
