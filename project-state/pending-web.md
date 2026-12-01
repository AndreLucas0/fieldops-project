# Web — Inventário de Telas e Status de Integração

> **Superseded em parte (2026-12-01, INT-FULL):** o outbox cobre INSPECTION/INSPECTION_RESPONSE/NON_CONFORMITY/EVIDENCE e o pull está integrado; F7, F8 e F13 foram resolvidos. Estado atual em `progress.md` › INT-FULL.

## Retomada de 26 de novembro de 2026

O catálogo oficial verificado é [FE-W01 a FE-W23](../docs/telas-frontend.md).
Mantivemos os fluxos e componentes dos colaboradores. Login, painel, usuários,
clientes, locais e equipamentos mantêm as rotas e os formulários já integrados
e o ambiente web usa a API real por padrão. A redefinição de senha ainda
depende do mecanismo previsto no PEND-01 do contrato.

| Telas | Incremento da retomada |
|---|---|
| FE-W13–FE-W17 | Rota do formulário de criação restabelecida. Construtor pode abrir rascunho a partir de uma publicação, preservando os snapshots históricos. Prévia distingue rascunho, versão atual e versão histórica selecionada. Histórico de versões voltou à navegação. |
| FE-W18–FE-W21 | O agendamento confirma atribuição e snapshot no mesmo `POST`. O seletor permite ao supervisor consultar só nomes e IDs dos profissionais ativos. O detalhe permite atribuir ou reatribuir em `DRAFT`/`ASSIGNED`. A API valida vínculo cliente/local/equipamento e bloqueia edição fora dos estados de planejamento. A revisão exibe GPS do início e da conclusão quando registrado. |
| FE-W22–FE-W23 | O modal de não conformidade abre a inspeção relacionada. `/audit` consulta eventos paginados e filtráveis por ação e inspeção, com acesso ADMIN/SUPERVISOR. O catálogo omite payloads e metadados. |

O Notion retornou 404 ao conector para o UUID da página. A automação de
navegador permaneceu indisponível para comparar os fluxos autenticados do
Lovable. A matriz cobre o contrato local. A sinalização de equipamento
obrigatório por modelo (PEND-F05) ainda depende do modelo de dados oficial.

**Atualização 2026-11-04:** o inventário histórico abaixo é superado pelo
[registro de recuperação](recovery-validation-20261104.md). Shell e navegação
estão implementados; FE-W14/16/17 agora têm componentes/rotas; FE-W18/19/20/21
foram recuperadas/integradas e corrigidas. FE-W20 mantém reatribuição em
ASSIGNED bloqueada pelo comportamento atual do backend; FE-W21 não inventa
GPS de execução ausente da consulta. FE-W23 continua bloqueada por F04.
Figma, F05/F07, decisões de backend e homologação real permanecem pendentes.

**Data da auditoria original:** 2026-10-14 (inventário histórico; os estados das telas abaixo foram atualizados conforme os incrementos de 2026-11-01)
**Branch atualizada:** `develop` (2026-11-01)
**Validação atual:** consulte as entradas datadas em `progress.md`; não use o resumo executivo histórico abaixo como estado atual.
**Fonte primária:** `docs/telas-frontend.md` §2, `docs/auditoria-frontend-backend.md`, `web/src/app/`

---

## Legenda de Status

- `COMPLETA` — tela implementada e integrada (sem blockers conhecidos)
- `PARCIAL` — componente existe mas divergências de contrato, campos faltantes ou shell ausente
- `AUSENTE` — nenhum componente ou rota correspondente encontrado

---

## Resumo executivo (2026-10-14)

| Status | Contagem | % |
|---|---:|---:|
| COMPLETA | 1 | 4% |
| PARCIAL | 3 | 13% |
| AUSENTE | 19 | 83% |

Raízes dos blockers transversais:

1. **Shell ausente** — não há menu lateral, botão de logout, toasts de sucesso/erro, nem cabeçalho de navegação. Toda tela que não seja Login ou Dashboard fica inacessível sem shell.
2. **6 de 8 serviços HTTP órfãos** — `UsersService`, `ClientsService`, `SitesService`, `EquipmentService`, `InspectionsService` e `NonConformitiesService` existem em `resources.ts` mas nenhuma tela os consome.
3. ~~**`displayOrder` ausente nos payloads do construtor**~~ — **RESOLVIDO 2026-10-14** (WEB-DISPLAYORDER): `addSection()` e `addItem()` agora incluem `displayOrder`. Ver `pending-features.md` WEB-DISPLAYORDER.
4. **URL inconsistente em `resources.ts`** — `list()`/`get()` usam `/templates/{id}`, enquanto `update()`, `createSection()`, `createItem()` usam `/inspection-templates/{id}`. O backend aceita ambos (dual mapping), mas `listVersions()` espera array e recebe `Page`.
5. ~~**Nested endpoints retornam `Page`, não array**~~ — **RESOLVIDO 2026-10-20** (WEB-NESTED-PAGE): `listByClient`, `listBySite` e `listVersions` passaram a devolver `Page<T>` via `api.getPage`; mock alinhado ao envelope. Ver `progress.md`.

---

## Inventário por tela

### FE-W01 — Login (web)

| Campo | Valor |
|---|---|
| Status | **PARCIAL** |
| Rota | `/login` |
| Componente | `web/src/app/features/login/login.component.ts` |
| Backend | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |

Implementado (após INT-011, 2026-10-05):
- Autenticação real via proxy dev (`npm run start:api`).
- Mensagem única para 401/400 ("E-mail ou senha inválidos.").
- Mensagem de rede para status 0; mensagem genérica para os demais erros.
- TECHNICIAN recebe mensagem explicativa e tem sessão local descartada sem laço.
- Identidade após F5 vem de `GET /auth/me` (refresh não traz `user`).

Blockers abertos:
- ~~**WEB-MOCK-AUTH**: com `npm start` (mock), login não funciona — sem mock de `/auth` e `provideMockSession()` não registrado.~~ — **RESOLVIDO 2026-10-14**: `provideCore(useMock)` agora inclui `provideMockSession()` quando `useMock=true`. Ver `pending-features.md` WEB-MOCK-AUTH.
- **D22**: orientação específica para conta inativa pendente de decisão de produto.
- **Shell ausente**: logout não existe.

---

### FE-W02 — Dashboard

| Campo | Valor |
|---|---|
| Status | **COMPLETA** (com ressalva de shell) |
| Rota | `/dashboard` |
| Componente | `web/src/app/features/dashboard/` |
| Backend | `GET /dashboard/summary`, `GET /dashboard/inspections-by-status`, `GET /dashboard/non-conformities-by-severity` |

Os três endpoints de dashboard estão implementados (BF-004) e a tela os consome corretamente. Indicadores: total de inspeções, overdue, por status, NCs por severidade.

Ressalva: sem shell, navegação para outras telas é impossível sem digitar URL direto.

---

### FE-W03 — Usuários — lista

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/users` |
| Serviço existente | `UsersService` em `resources.ts` (list, get, create, update, setStatus, resetPassword) |

`CatalogListComponent` implementa listagem, filtros, paginação e ações ADMIN para editar, mudar situação com confirmação e solicitar redefinição de senha.

---

### FE-W04 — Usuário — cadastro/edição

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | Modal sobre `/users` (PEND-F01 resolvida) |

`UserFormDialogComponent` valida campos do contrato, exige senha com 8–255 caracteres só na criação e não envia senha ao atualizar. A mensagem da redefinição é apresentada como recebida; o mecanismo real permanece pendente em PEND-01.

---

### FE-W05 — Clientes — lista

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/clients` |
| Serviço existente | `ClientsService` em `resources.ts` |

`ClientsListComponent` lista, filtra e pagina clientes, com edição/status restritos a ADMIN. ADMIN e SUPERVISOR podem abrir os locais do cliente; o link abre `/clients/:clientId/sites`.

Alinhamento visual (2026-11-01): cabeçalhos Cliente/CNPJ/Contato/Locais/Situação/Ações; a contagem usa `GET /clients/{clientId}/sites` e o link abre `/clients/:clientId/sites`.

---

### FE-W06 — Cliente — cadastro/edição

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | Modal sobre `/clients` (decisão em `docs/telas-frontend.md`) |

`ClientFormDialogComponent` cria e edita clientes com validação e erros de campo da API.

---

### FE-W07 — Locais de um cliente

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/clients/:clientId/sites` |
| Contrato | `GET /clients/{clientId}/sites` → `Page<SiteResponse>` |

`CatalogListComponent` renderiza a lista no contexto do cliente usando `SitesService.listByClient()`, que preserva a paginação `Page` do contrato. O caminho é alcançado pelo link de contagem em FE-W05.

---

### FE-W08 — Locais — lista

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/sites` |
| Serviço existente | `SitesService` em `resources.ts` |

`CatalogListComponent` lista, filtra, pagina, ordena e resolve o nome do cliente. A criação/edição e ativação/inativação ficam disponíveis conforme perfil; a ação contextual abre equipamentos filtrados pelo local.

Alinhamento visual (2026-11-01): endereço, coordenadas, contato em duas linhas e contagem de equipamentos; a contagem usa `GET /sites/{siteId}/equipment` e abre FE-W10.

---

### FE-W09 — Local — cadastro/edição

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | Modal sobre `/sites` (decisão em `docs/telas-frontend.md`) |

`SiteFormDialogComponent` valida os campos e mantém o cliente imutável na edição.

---

### FE-W10 — Equipamentos de um local

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/sites/:siteId/equipment` |
| Contrato | `GET /sites/{siteId}/equipment` → `Page<EquipmentResponse>` |

`CatalogListComponent` renderiza a lista no contexto do local usando `EquipmentService.listBySite()`, com paginação `Page`. O caminho é alcançado pelo link de contagem de equipamentos em FE-W08.

---

### FE-W11 — Equipamentos — lista

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/equipment` |
| Serviço existente | `EquipmentService` em `resources.ts` |

`CatalogListComponent` lista, filtra, pagina e ordena equipamentos; a coluna segue TAG, patrimônio, nº de série, fabricante/modelo, local e situação. A ação QR gera a imagem no navegador usando o `qrCode` persistido; a ação Histórico consulta `GET /inspections?equipmentId=...` em modo somente leitura. Busca por QR continua usando o endpoint existente; edição e mudança de estado seguem as permissões documentadas.

---

### FE-W12 — Equipamento — cadastro/edição

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | Modal sobre `/equipment` (decisão em `docs/telas-frontend.md`) |

`EquipmentFormDialogComponent` exige local ativo e QR na criação; local e QR permanecem imutáveis na edição.

---

### FE-W13 — Modelos de inspeção — lista

| Campo | Valor |
|---|---|
| Status | **PARCIAL** |
| Rota | `/inspection-templates` |
| Componente | `web/src/app/features/inspection-templates/` |
| Backend | `GET /inspection-templates` (alias `/templates`) |

Implementado: listagem de modelos existe e renderiza.

Blockers:
- Shell ausente: sem menu lateral, não se chega à tela sem digitar URL.
- Botão "Novo modelo" aponta para FE-W14, que não existe.
- `listVersions()` em `TemplatesService` espera array; backend retorna `Page`.

---

### FE-W14 — Novo modelo

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspection-templates/new` |
| Backend | `POST /inspection-templates` |

Nenhum componente de criação de modelo.

---

### FE-W15 — Editar modelo (construtor)

| Campo | Valor |
|---|---|
| Status | **PARCIAL** |
| Rota | `/inspection-templates/:templateId/edit` |
| Componente | `web/src/app/features/inspection-templates/` (editor/builder) |
| Backend | `GET/PUT /inspection-templates/{id}`, `GET/POST .../sections`, `PUT .../sections/{id}`, `POST .../sections/{id}/items`, `PUT .../items/{id}` |

Implementado: editor visual de seções e itens existe e está roteado.

Blockers:
- ~~**`displayOrder` ausente (F1/F2)**~~ — **RESOLVIDO 2026-10-14** (WEB-DISPLAYORDER): `addSection()` envia `{ ...result, displayOrder: this.sections().length + 1 }` e `addItem()` envia `{ ...result, displayOrder: (section.items ?? []).length + 1 }`. 2 testes RED→GREEN; regressão 203/203 GREEN.
- **Reordenação ainda retorna 400**: `PUT .../sections/{id}` e `PUT .../items/{id}` não incluem todos os campos obrigatórios. Aguarda ciclo de implementação dedicado.
- **Shell ausente**: construtor inacessível sem URL direta.
- Publicar modelo funciona (`POST .../publish` sem corpo).

---

### FE-W16 — Prévia do modelo

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspection-templates/:templateId/preview` |

Nenhum componente.

---

### FE-W17 — Versões do modelo

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspection-templates/:templateId/versions` |
| Serviço existente | `TemplatesService.listVersions()` em `resources.ts` |

Serviço existe mas nenhuma tela o consome. Divergência: espera array, recebe `Page`.

---

### FE-W18 — Inspeções — acompanhamento

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspections` |
| Serviço existente | `InspectionsService` em `resources.ts` (list, get, create, assign, cancel, beginReview, approve, reject) |

Serviço com 10+ métodos existe mas é completamente órfão. Rota ausente de `app.routes.ts`.

Divergência a resolver: `GET /inspections/{id}` retorna `InspectionResponse` (plano); web espera `InspectionDetail` (com respostas e evidências).

---

### FE-W19 — Nova inspeção

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspections/new` |
| Backend | `POST /inspections` |

Depende de FE-W18 e do shell.

---

### FE-W20 — Detalhe da inspeção

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspections/:inspectionId` |

Depende de FE-W18.

---

### FE-W21 — Revisão da inspeção

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/inspections/:inspectionId/review` |
| Perfil | SUPERVISOR |
| Backend | `POST .../begin-review`, `POST .../approve`, `POST .../reject` |

Nenhum componente de revisão.

---

### FE-W22 — Não conformidades — lista

| Campo | Valor |
|---|---|
| Status | **COMPLETA (2026-11-01)** |
| Rota documentada | `/non-conformities` |
| Serviço existente | `NonConformitiesService` em `resources.ts` |

`CatalogListComponent` apresenta criticidade, item, descrição, contagem de evidências associadas, inspeção relacionada resolvida e data ISO, com filtros por severidade e inspeção. A API já suporta `inspectionId`; evidências são contadas por vínculo `nonConformityId`. A ação de consulta abre um modal somente leitura; a rota FE-W20 permanece ausente e edição/tratamento de NC não pertencem ao MVP.

---

### FE-W23 — Auditoria

| Campo | Valor |
|---|---|
| Status | **AUSENTE** |
| Rota documentada | `/audit` |

Sem endpoint de backend definido (PEND-08 — escopo futuro). Mantida no inventário pois a rota está mapeada em `interface-admnistrativa-web.md` §14.3.

---

## Mapa de serviços HTTP (`resources.ts`)

| Serviço | Telas consumidoras | Status |
|---|---|---|
| `TemplatesService` | FE-W13 (list), FE-W15 (builder) | PARCIALMENTE CONSUMIDO |
| `DashboardService` | FE-W02 | CONSUMIDO |
| `UsersService` | FE-W03/04 | CONSUMIDO |
| `ClientsService` | FE-W05/06 | CONSUMIDO |
| `SitesService` | FE-W07/W08/09 | CONSUMIDO |
| `EquipmentService` | FE-W10/W11/12 | CONSUMIDO |
| `InspectionsService` | FE-W11 (histórico), FE-W22 (filtro, contagem e detalhes relacionados) | CONSUMIDO |
| `NonConformitiesService` | FE-W22 | CONSUMIDO |

FE-W07 e FE-W10 usam as operações aninhadas paginadas de `SitesService` e `EquipmentService`; as linhas antigas de F14/F15 foram resolvidas.

---

## Divergências de contrato abertas

| ID | Descrição | Impacto |
|---|---|---|
| ~~F1~~ | ~~`createSection()` não envia `displayOrder` → 400~~ | **RESOLVIDA 2026-10-14** (WEB-DISPLAYORDER) |
| ~~F2~~ | ~~`createItem()` não envia `displayOrder` → 400~~ | **RESOLVIDA 2026-10-14** (WEB-DISPLAYORDER) |
| F13 | `listVersions()` itera array; backend retorna `Page` | FE-W17 quebraria |
| ~~F14~~ | ~~`GET /clients/{clientId}/sites` retorna `Page`, não array~~ | **RESOLVIDA 2026-11-01** — `SitesService.listByClient()` preserva `Page` |
| ~~F15~~ | ~~`GET /sites/{siteId}/equipment` retorna `Page`, não array~~ | **RESOLVIDA 2026-11-01** — `EquipmentService.listBySite()` preserva `Page` |
| F16 | ~~Sem proxy/CORS em dev~~ | **RESOLVIDA** INT-011 (`npm run start:api`) |
| F17 | ~~F5 deslogava (refresh sem `user`)~~ | **RESOLVIDA** INT-011 (`GET /auth/me`) |

---

## Próximos passos recomendados (inventário original de 2026-10-14; supersedido para telas já concluídas)

Em ordem de desbloqueio:

1. ~~**WEB-SHELL** — menu lateral, logout, toasts.~~ — concluído em 2026-11-01; ver `progress.md`.
2. ~~**WEB-DISPLAYORDER** — incluir `displayOrder` nos payloads do construtor.~~ — **RESOLVIDO 2026-10-14**.
3. ~~**WEB-MOCK-AUTH** — mock de `/auth` para `npm start`.~~ — **RESOLVIDO 2026-10-14**.
4. ~~**FE-W03 + FE-W04** (Usuários)~~ — concluídas em 2026-11-01; ver `progress.md`.
5. ~~**FE-W05–W12** (Clientes, Locais, Equipamentos)~~ — listas/contextos e modais concluídos em 2026-11-01; ver `progress.md`.
6. **FE-W18–W21** (Inspeções e Revisão) — maior complexidade; dependem de cadastros e shell.
