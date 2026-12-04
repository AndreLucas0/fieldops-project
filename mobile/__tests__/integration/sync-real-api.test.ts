/**
 * @jest-environment node
 *
 * Offline-first sync contra a API REAL (sem mock de API). Só roda com
 * `FIELDOPS_REAL_API=1` e a API em http://localhost:8090/api/v1 (seed carregado).
 * Mocks mantidos: expo-sqlite (Map em memória no jest.setup.js, que faz o papel do
 * banco do aparelho), SecureStore, expo-file-system e expo-network (nativos).
 */
/// <reference types="node" />
import { randomUUID as nodeRandomUUID } from 'node:crypto';

import * as Network from 'expo-network';

import { ApiClient } from '@/services/api-client';
import { AuthService } from '@/services/auth-service';
import { configureApi, getApiConfig } from '@/services/config';
import { queueEvidence } from '@/features/evidence/evidence-outbox';
import { queueNonConformity } from '@/features/non-conformities/use-non-conformities';
import { queueInspectionTransition } from '@/features/inspections/inspection-outbox';
import {
  countPendingEntries,
  getFailedEntries,
  getOutboxEntry,
  getPendingEntries,
  getSyncMetadata,
  readCachedResponse,
  upsertOutboxEntry,
} from '@/services/local-db';
import { refreshOfflineData } from '@/services/offline-data';
import { discardOutboxEntry, syncPendingIfOnline } from '@/services/sync-service';

// O mock global de expo-crypto gera ids sequenciais fixos: colidiriam entre execuções
// (idempotência no servidor). Aqui os ids precisam ser únicos de verdade.
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => require('node:crypto').randomUUID()) }));

const BASE_URL = 'http://localhost:8090/api/v1';
const PASSWORD = 'FieldOps@2026';
const SEED = {
  clientId: '20000000-0000-0000-0000-000000000001',
  siteId: '30000000-0000-0000-0000-000000000001',
  equipmentId: '40000000-0000-0000-0000-000000000001',
};
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
  'base64',
);

function ncPayload(inspectionId: string, snapshotId: string, createdAtDevice: string) {
  return {
    inspectionId,
    title: 'Bateria com avaria',
    description: 'Terminal oxidado.',
    severity: 'HIGH',
    snapshotId,
    createdAtDevice,
  };
}

const d = process.env.FIELDOPS_REAL_API === '1' ? describe : describe.skip;

// O `fetch` global do jest-expo é o stub do expo/fetch (sem rede real): a HTTP real sai por
// node:http. O multipart é montado à mão com os bytes do arquivo, como o expo/fetch faria
// no aparelho a partir da parte `{ name, type, bytes() }`.
type Part = { name: string; type: string; bytes: () => Promise<Uint8Array> };
class DeviceFormData {
  entries: [string, string | Part][] = [];
  append(name: string, value: string | Part) {
    this.entries.push([name, value]);
  }
}
let httpCalls: string[] = [];
const RealFormData = globalThis.FormData;

async function encodeMultipart(form: DeviceFormData) {
  const nl = String.fromCharCode(13, 10);
  const boundary = `----fieldops${nodeRandomUUID()}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of form.entries) {
    if (typeof value === 'string') {
      chunks.push(Buffer.from(`--${boundary}${nl}Content-Disposition: form-data; name="${name}"${nl}${nl}${value}${nl}`));
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}${nl}Content-Disposition: form-data; name="${name}"; filename="${value.name}"${nl}Content-Type: ${value.type}${nl}${nl}`,
        ),
        Buffer.from(await value.bytes()),
        Buffer.from(nl),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--${nl}`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function nodeFetch(input: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {}) {
  const headers = { ...(init.headers ?? {}) };
  let body: Buffer | undefined;
  if (init.body instanceof DeviceFormData) {
    const m = await encodeMultipart(init.body);
    body = m.body;
    headers['Content-Type'] = m.contentType;
  } else if (typeof init.body === 'string') {
    body = Buffer.from(init.body);
  }
  if (body) headers['Content-Length'] = String(body.length);
  const http = require('node:http') as typeof import('node:http');
  return new Promise<{ status: number; text: () => Promise<string> }>((resolve, reject) => {
    const req = http.request(input, { method: init.method ?? 'GET', headers, signal: init.signal }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        resolve({ status: res.statusCode ?? 0, text: async () => text });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// ---- Admin/supervisor: HTTP simples (setup e verificação do servidor) ----
async function api(path: string, token: string | null, method = 'GET', body?: unknown, ok = [200, 201]) {
  const res = await nodeFetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.text().then((t) => (t ? JSON.parse(t) : null)).catch(() => null);
  if (!ok.includes(res.status)) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function loginPlain(email: string) {
  return api('/auth/login', null, 'POST', { email, password: PASSWORD });
}

// fetch do "aparelho" injetado no ApiClient: registra cada chamada.
const deviceFetch = (async (input: string, init: Parameters<typeof nodeFetch>[1]) => {
  httpCalls.push(`${init?.method ?? 'GET'} ${String(input).replace(BASE_URL, '')}`);
  return nodeFetch(String(input), init);
}) as unknown as typeof fetch;

function setNetwork(online: boolean) {
  jest.mocked(Network.getNetworkStateAsync).mockResolvedValue({
    isConnected: online,
    isInternetReachable: online,
  } as Network.NetworkState);
}

interface Snapshot { id: string; responseType: string; title: string }
interface Fixture { id: string; items: Snapshot[] }

d('sync offline-first contra a API real', () => {
  jest.setTimeout(90_000);

  let client: ApiClient;
  let auth: AuthService;
  let adminToken: string;
  let supervisorToken: string;
  let techId: string;
  let supervisorId: string;
  let templateVersionId: string;
  let techToken: string;

  async function createAssigned(title: string): Promise<Fixture> {
    const created = await api('/inspections', adminToken, 'POST', {
      ...SEED,
      templateVersionId,
      technicianId: techId,
      supervisorId,
      title,
      priority: 'MEDIUM',
      scheduledFor: new Date(Date.now() + 3_600_000).toISOString(),
      assignImmediately: true,
    });
    expect(created.status).toBe('ASSIGNED');
    const detail = await api(`/mobile/inspections/${created.id}`, techToken);
    return { id: created.id, items: detail.items };
  }

  const serverDetail = (id: string) => api(`/mobile/inspections/${id}`, techToken);

  beforeAll(async () => {
    configureApi({ mockEnabled: false, baseUrl: BASE_URL, timeoutMs: 30_000 });
    expect(getApiConfig().mockEnabled).toBe(false);
    expect(getApiConfig().baseUrl).toBe(BASE_URL);
    (globalThis as { FormData: unknown }).FormData = DeviceFormData;

    const admin = await loginPlain('admin@fieldops.local');
    adminToken = admin.accessToken;
    const supervisor = await loginPlain('supervisor@fieldops.local');
    supervisorToken = supervisor.accessToken;
    supervisorId = supervisor.user.id;

    // Modelo próprio com SINGLE_CHOICE (o do seed só tem CONFORMITY), como no smoke-release.
    const suffix = nodeRandomUUID().slice(0, 8);
    const template = await api('/inspection-templates', adminToken, 'POST', {
      title: `SYNC-REAL ${suffix}`,
      category: 'Homologação',
    });
    const section = await api(`/inspection-templates/${template.id}/sections`, adminToken, 'POST', {
      title: 'Geral',
      displayOrder: 1,
    });
    const items = [
      { title: 'Conforme?', responseType: 'CONFORMITY', required: true },
      { title: 'Tipo de combustível', responseType: 'SINGLE_CHOICE', required: true, optionsJson: JSON.stringify({ options: ['Diesel', 'Gas'] }) },
      { title: 'Horímetro', responseType: 'NUMBER', required: true },
      { title: 'Observação geral', responseType: 'TEXT_SHORT', required: true },
    ];
    for (const [i, item] of items.entries()) {
      await api(`/inspection-templates/${template.id}/sections/${section.id}/items`, adminToken, 'POST', {
        ...item,
        displayOrder: i + 1,
      });
    }
    const version = await api(`/inspection-templates/${template.id}/publish`, adminToken, 'POST');
    templateVersionId = version.id;

    client = new ApiClient({ fetchImpl: deviceFetch });
    auth = new AuthService({ client, navigation: { toLogin: () => undefined } });
  });

  afterAll(() => {
    (globalThis as { FormData: unknown }).FormData = RealFormData;
  });

  let main: Fixture;
  let startedAt: string;
  const queued = { responses: [] as string[], nc: '', evidence: '', start: '', submit: '' };
  const ncId = nodeRandomUUID();
  const evidenceKey = nodeRandomUUID();
  const payloads = new Map<string, { id: string; entityId: string; payload: string }>();

  function respond(item: Snapshot, inspectionId: string) {
    // Mesmo formato de `use-checklist.ts` (send): SINGLE_CHOICE vai em valueChoice.
    const value: Record<string, unknown> =
      item.responseType === 'CONFORMITY'
        ? { conformity: 'NON_CONFORMING', observation: 'Terminal com avaria.' }
        : item.responseType === 'SINGLE_CHOICE'
          ? { valueText: 'Diesel' }
          : item.responseType === 'NUMBER'
            ? { valueNumber: 1234.5 }
            : { valueText: 'Tudo certo' };
    const isChoice = item.responseType === 'SINGLE_CHOICE';
    return {
      inspectionId,
      valueText: isChoice ? null : ((value.valueText as string) ?? null),
      valueNumber: (value.valueNumber as number) ?? null,
      valueBoolean: null,
      valueDate: null,
      valueChoice: isChoice ? (value.valueText as string) : null,
      observation: (value.observation as string) ?? null,
      conformity: (value.conformity as string) ?? null,
    };
  }

  async function enqueueResponse(id: string, inspectionId: string, entityId: string, payload: unknown) {
    const row = { id, inspectionId, entityType: 'INSPECTION_RESPONSE', entityId, operationType: 'UPSERT', baseVersion: 0, payload: JSON.stringify(payload) };
    await upsertOutboxEntry(row);
    payloads.set(id, { id, entityId, payload: row.payload });
  }

  // O jest.setup.js limpa SQLite/SecureStore/mocks a cada `it`; o fluxo é um só (o aparelho
  // não esquece o outbox entre passos), então os passos rodam em sequência dentro de um teste.
  const steps: [string, () => Promise<void>][] = [];

  steps.push(["1. login do técnico (auth-service) e download da inspeção para o armazenamento local", async () => {
    setNetwork(true);
    const session = await auth.login({ email: 'tecnico@fieldops.local', password: PASSWORD });
    expect(auth.role).toBe('TECHNICIAN');
    techToken = session.accessToken;
    techId = auth.user!.id;

    main = await createAssigned(`SYNC-REAL main ${Date.now()}`);
    expect(main.items.map((i) => i.responseType)).toEqual(['CONFORMITY', 'SINGLE_CHOICE', 'NUMBER', 'TEXT_SHORT']);

    await refreshOfflineData(client);
    expect(await getSyncMetadata('last_pull_cursor')).toBeTruthy();
    const cached = await readCachedResponse<{ id: string; status: string; items: unknown[] }>(
      `/mobile/inspections/${main.id}`,
    );
    expect(cached).toMatchObject({ id: main.id, status: 'ASSIGNED' });
    expect(cached!.items).toHaveLength(4);
  }]);

  steps.push(["2. offline: START, respostas, NC, evidência e SUBMIT só no outbox, sem nenhuma chamada HTTP", async () => {
    setNetwork(false);
    httpCalls = [];
    startedAt = new Date().toISOString();
    const location = { latitude: -23.5, longitude: -47.4, accuracyMeters: 10, capturedAt: startedAt };

    queued.start = await queueInspectionTransition(main.id, { status: 'IN_PROGRESS', startedAtDevice: startedAt, location });
    for (const item of main.items) {
      const id = nodeRandomUUID();
      queued.responses.push(id);
      await enqueueResponse(id, main.id, item.id, respond(item, main.id));
    }
    // NC enfileirada pela mesma função da tela (use-non-conformities.ts), ligada ao item CONFORMITY.
    queued.nc = await queueNonConformity({
      id: ncId,
      inspectionId: main.id,
      inspectionItemId: main.items[0].id,
      title: 'Bateria com avaria',
      description: 'Terminal oxidado.',
      severity: 'HIGH',
      status: 'OPEN',
      createdAtDevice: startedAt,
      createdAt: startedAt,
      updatedAt: startedAt,
      version: 0,
    });
    // Foto real (PNG) no lugar do conteúdo fictício do mock de expo-file-system.
    const { File } = require('expo-file-system');
    jest.spyOn(File.prototype, 'bytes').mockResolvedValue(new Uint8Array(PNG));
    queued.evidence = await queueEvidence({
      inspectionId: main.id,
      fileUri: 'file:///cache/foto.png',
      idempotencyKey: evidenceKey,
      inspectionItemId: main.items[0].id,
      capturedAtDevice: startedAt,
      location: { latitude: -23.5, longitude: -47.4 } as never,
    });
    queued.submit = await queueInspectionTransition(main.id, { status: 'SUBMITTED', completedAtDevice: new Date().toISOString(), location });

    const result = await syncPendingIfOnline(client);
    expect(result).toEqual({ synced: 0, failed: 0 });
    expect(httpCalls).toEqual([]);
    // START + 4 respostas + NC + EVIDENCE + SUBMIT
    expect(await countPendingEntries()).toBe(8);
    expect((await serverDetail(main.id)).status).toBe('ASSIGNED');
  }]);

  steps.push(["3. online: syncPendingIfOnline envia tudo; outbox COMPLETED e servidor SUBMITTED", async () => {
    setNetwork(true);
    httpCalls = [];
    const result = await syncPendingIfOnline(client);
    // eslint-disable-next-line no-console
    console.log('sync result', result, httpCalls);
    // Conclusão com foto no aparelho pode esperar a sincronização seguinte; uma 2ª rodada cobre isso.
    if ((await countPendingEntries()) > 0) await syncPendingIfOnline(client);

    expect(await countPendingEntries()).toBe(0);
    expect(await getFailedEntries()).toEqual([]);
    for (const id of [queued.start, ...queued.responses, queued.nc, queued.evidence, queued.submit]) {
      const row = await getOutboxEntry(id);
      expect(row).toMatchObject({ synced: 1, status: 'COMPLETED' });
    }

    const detail = await serverDetail(main.id);
    expect(detail.status).toBe('SUBMITTED');
    expect(detail.responses).toHaveLength(4);
    const byItem = new Map<string, Record<string, unknown>>(
      detail.responses.map((r: Record<string, unknown>) => [r.inspectionItemId as string, r]),
    );
    const choiceItem = main.items.find((i) => i.responseType === 'SINGLE_CHOICE')!;
    expect(byItem.get(choiceItem.id)).toMatchObject({ valueChoice: 'Diesel' });
    expect(byItem.get(main.items[0].id)).toMatchObject({ conformity: 'NON_CONFORMING', observation: 'Terminal com avaria.' });
    expect(Number(byItem.get(main.items[2].id)!.valueNumber)).toBe(1234.5);
    expect(detail.nonConformities).toHaveLength(1);
    expect(detail.nonConformities[0]).toMatchObject({ id: ncId, title: 'Bateria com avaria', severity: 'HIGH' });

    const evidence = await api(`/inspections/${main.id}/evidence`, techToken);
    expect(evidence).toHaveLength(1);
    expect(evidence[0].responseId).toBe(byItem.get(main.items[0].id)!.id);
    const full = await api(`/inspections/${main.id}`, adminToken);
    expect(full.status).toBe('SUBMITTED');
  }]);

  steps.push(["4. idempotência (RN-068): reenviar as mesmas operações não duplica nada no servidor", async () => {
    const before = await serverDetail(main.id);
    const evBefore = await api(`/inspections/${main.id}/evidence`, techToken);

    // Reinsere as MESMAS entradas (mesmos operationId / idempotencyKey), como após resposta perdida.
    await upsertOutboxEntry({ id: queued.start, inspectionId: main.id, entityType: 'INSPECTION', entityId: main.id, operationType: 'UPSERT', baseVersion: 0, payload: JSON.stringify({ status: 'IN_PROGRESS', startedAtDevice: startedAt }) });
    for (const id of queued.responses) {
      const p = payloads.get(id)!;
      await upsertOutboxEntry({ id, inspectionId: main.id, entityType: 'INSPECTION_RESPONSE', entityId: p.entityId, operationType: 'UPSERT', baseVersion: 0, payload: p.payload });
    }
    await upsertOutboxEntry({ id: queued.nc, inspectionId: main.id, entityType: 'NON_CONFORMITY', entityId: ncId, operationType: 'UPSERT', baseVersion: 0, payload: JSON.stringify(ncPayload(main.id, main.items[0].id, startedAt)) });
    await queueEvidence({ inspectionId: main.id, fileUri: 'file:///cache/foto.png', idempotencyKey: evidenceKey, inspectionItemId: main.items[0].id, capturedAtDevice: startedAt });
    expect(await countPendingEntries()).toBe(7);

    httpCalls = [];
    await syncPendingIfOnline(client);
    // eslint-disable-next-line no-console
    console.log('replay', httpCalls, await getFailedEntries());
    expect(await countPendingEntries()).toBe(0);
    expect(await getFailedEntries()).toEqual([]);

    const after = await serverDetail(main.id);
    expect(after.status).toBe('SUBMITTED');
    expect(after.responses).toHaveLength(before.responses.length);
    expect(after.nonConformities).toHaveLength(1);
    expect(await api(`/inspections/${main.id}/evidence`, techToken)).toHaveLength(evBefore.length);
  }]);

  steps.push(["5. isolamento de falhas (RN-070): uma operação inválida não derruba as demais", async () => {
    const iso = await createAssigned(`SYNC-REAL isolamento ${Date.now()}`);
    const t = new Date().toISOString();
    const startId = await queueInspectionTransition(iso.id, { status: 'IN_PROGRESS', startedAtDevice: t });
    const good1 = nodeRandomUUID();
    const bad = nodeRandomUUID();
    const good2 = nodeRandomUUID();
    await enqueueResponse(good1, iso.id, iso.items[0].id, respond(iso.items[0], iso.id));
    await enqueueResponse(bad, iso.id, nodeRandomUUID(), respond(iso.items[0], iso.id)); // item inexistente
    await enqueueResponse(good2, iso.id, iso.items[1].id, respond(iso.items[1], iso.id));

    const result = await syncPendingIfOnline(client);
    // O servidor aplica as operações em ordem e, após a recusa, devolve DEPENDENCY_FAILED para as
    // seguintes da mesma inspeção. RN-070: o app NÃO as apaga; elas seguem na fila para reenvio.
    expect(result.failed).toBeGreaterThanOrEqual(1);
    for (const id of [startId, good1]) expect(await getOutboxEntry(id)).toMatchObject({ synced: 1, status: 'COMPLETED' });
    expect(await getOutboxEntry(bad)).toMatchObject({ synced: 0, status: 'REJECTED', last_error: 'Snapshot not found' });
    expect(await getOutboxEntry(good2)).toMatchObject({ synced: 0, status: 'FAILED' });
    expect((await getPendingEntries(iso.id)).map((r) => r.id)).toEqual([good2]);

    // O técnico descarta a recusada (aba Sincronização); a restante sobe no envio seguinte.
    await discardOutboxEntry((await getOutboxEntry(bad))!);
    await syncPendingIfOnline(client);
    expect(await getOutboxEntry(good2)).toMatchObject({ synced: 1, status: 'COMPLETED' });
    expect(await countPendingEntries()).toBe(0);

    const detail = await serverDetail(iso.id);
    expect(detail.status).toBe('IN_PROGRESS');
    expect(detail.responses.map((r: { inspectionItemId: string }) => r.inspectionItemId).sort()).toEqual(
      [iso.items[0].id, iso.items[1].id].sort(),
    );
  }]);

  steps.push(["6. pull: após aprovação pelo supervisor, o app atualiza o estado local para APPROVED", async () => {
    await api(`/inspections/${main.id}/begin-review`, supervisorToken, 'POST');
    expect((await api(`/inspections/${main.id}/approve`, supervisorToken, 'POST')).status).toBe('APPROVED');

    setNetwork(true);
    expect((await readCachedResponse<{ status: string }>(`/mobile/inspections/${main.id}`))!.status).toBe('SUBMITTED');
    await syncPendingIfOnline(client); // sem pendências: só o pull incremental
    expect((await readCachedResponse<{ status: string }>(`/mobile/inspections/${main.id}`))!.status).toBe('APPROVED');
  }]);

  it('fluxo completo: login, download, offline, sync, idempotência, isolamento e pull', async () => {
    for (const [name, run] of steps) {
      // eslint-disable-next-line no-console
      console.log('PASSO', name);
      await run().catch((error: unknown) => {
        throw new Error(`Passo "${name}" falhou: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      });
    }
  });
});
