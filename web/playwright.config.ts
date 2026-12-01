import { defineConfig, devices } from '@playwright/test';

/**
 * E2E contra a API real (sem mocks). Os servidores sobem manualmente:
 *   - backend em http://localhost:8090
 *   - `npm run start:api` (proxy /api/v1 -> :8090) em http://localhost:4200
 * Variáveis: E2E_BASE_URL (web) e E2E_API_URL (API, usada pelo cliente HTTP dos testes).
 * Os arquivos terminam em `.e2e.ts` para o `ng test` (Vitest, `*.spec.ts`) não os descobrir.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
