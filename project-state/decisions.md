# Technical Decisions
## 2026-12-09 — HTTP sem TLS liberado no APK Android

- O servidor de demonstração expõe a API só por HTTP (`32.196.168.59`). Para o APK
  release alcançá-lo, `usesCleartextTraffic` foi ligado via `expo-build-properties`
  para todo o app. É uma concessão da demonstração acadêmica: com HTTPS no backend,
  a flag deve voltar a `false`.
- A URL da API no EAS fica em `eas.json` (`build.preview.env`), porque o `.env`
  local não é enviado. Na CI ela continua vindo de `vars.FIELDOPS_API_BASE_URL`.


## 2026-12-01 — Correções de integração da INT-FULL

- **NC via sync aceita `createdAtDevice`.** O OpenAPI (`NonConformityCreateRequest`) e o app já
  usavam o campo, e a coluna `created_at_device` existe. O backend era o lado divergente, então a
  correção foi feita nele e o mobile não mudou. No backend o campo segue opcional, para não quebrar
  quem cria NC por HTTP sem ele.
- **Assinador S3 com path-style quando há endpoint explícito** (local e s3mock). Com AWS
  (`useAwsDefaults`), o SDK resolve sozinho e nada muda.
- **Guarda web em link direto ou F5 para rota proibida**: redireciona para `/dashboard` e avisa depois
  da navegação. Na navegação interna continua retornando `false`, e a tela atual fica.
- **Seletores percorrem as páginas** (`fetchAllPages`), em vez de aumentar `size`, que o contrato limita a 100.
- **Teste de sync mobile contra a API real é opt-in** (`FIELDOPS_REAL_API=1`): exige a stack em execução,
  e o `npm test` padrão continua offline.

## 2026-12-01 — responses:batch não será implementado

`POST /inspections/{id}/responses:batch` aparece no catálogo de endpoints
(`api-rest.md` §12.11, `contrato-backend-frontend.md` §405,
`telas-frontend.md:1840`). A exigência funcional correspondente é PBI-051
(envio em lote respeitando dependências) e RN-068 a RN-070 (idempotência e
falha isolada). Ela já é atendida por `POST /mobile/sync/push`, que o próprio
contrato define como canal de envio em lote (`contrato-backend-frontend.md:1061`).
O mobile usa esse canal para os quatro tipos do outbox. Nenhum cliente chama
`responses:batch`. Implementá-lo duplicaria as regras de conflito e
idempotência em um segundo caminho sem consumidor. O OpenAPI mantém a rota
marcada `x-implementation-status: not-implemented`. Reavaliar se surgir
consumidor fora do sync.

## 2026-12-01 — RN-029 com mínimo de 10 caracteres na API

A justificativa de cancelamento passa a exigir de 10 a 500 caracteres na API,
sem contar espaços nas pontas. O critério é o mesmo de
`inspection-cancel-dialog.component.ts`. O dono escolheu alinhar a API ao web,
em vez de manter o mínimo de 1 caractere. Clientes que enviem justificativas
curtas recebem 400. Validação por `@Pattern` em `CancelInspectionRequest`.

## 2026-12-01 — Contrato: valueChoice, alias /templates e responses:batch

`valueChoice` é campo próprio das respostas SINGLE_CHOICE, conforme o
`InspectionResponseCreateRequest` e o sync push já existentes. A adição ao DTO
de leitura e ao OpenAPI é aditiva. O web usa só o caminho documentado,
`/inspection-templates`. O alias `/templates` continua no backend por
compatibilidade. `responses:batch` fica no OpenAPI marcado como não implementado,
para não apagar o contrato sem uma decisão de produto.

## 2026-11-26 — Health check e validação em PostgreSQL 16

A API permite `GET /api/v1/actuator/health` sem JWT para o ALB, com detalhes
e componentes ocultos no perfil `prod`. O caminho de componente e as rotas
de negócio continuam sujeitos à autenticação. O Testcontainers usa
`postgres:16-alpine`, a mesma série do Compose e do plano de RDS.

O artefato da API parte do JAR testado e roda com UID/GID `10001`. A imagem
base Temurin 21 é fixada por digest. O cenário HTTP usa os dados de catálogo e
usuários da seed apenas em ambiente local isolado. O APK da CI usa dados
simulados e a assinatura de teste fornecida pelo template Expo.

## 2026-11-26 — Modelos, agendamento e ambientes de teste

`POST /inspection-templates/{id}/versions/draft` reaproveita a clonagem do
checklist publicado. Prévia e histórico selecionam snapshots por ID, e os
dados gerais de um modelo ativo continuam protegidos pelo contrato existente.
O incremento do agendamento adiciona `assignImmediately`, mantendo o estado
`DRAFT` para consumidores que omitem o parâmetro. O painel solicita a
atribuição no mesmo ato. Reatribuição permite DRAFT e ASSIGNED. O catálogo
global de auditoria oferece apenas o resumo para ADMIN e SUPERVISOR.

O APK configurado posteriormente à primeira CI usa API real e assinatura
de teste do template Expo. Apenas as suítes automatizadas habilitam mocks.

## 2026-11-04 — recuperação preserva contrato e histórico

Autorizada execução integral pelo usuário. Base isolada de develop incorpora
main, web_front_2 e branch_leo sem reescrita ou exclusão. Correções de leitura
implementam InspectionDetail/templateId/publishedBy já previstos no OpenAPI;
não alteram persistência, escrita ou autorização. publishedById legado mantido.
Atualizações de segurança preservam Angular 21/Expo 57; não executar correções
automáticas que mudem SDK ou regras de produto. Evidências, limites e decisões
ainda necessárias em [recovery-validation-20261104.md](recovery-validation-20261104.md).

This file records important project decisions that future Claude Code
sessions should understand.

## Decision Format

### [DATE] — [TITLE]

Context:
...

Decision:
...

Reason:
...

Alternatives considered:
...

Impact:
...

Status:
ACTIVE / SUPERSEDED

---

### [2026-10-21] — CONFLICT-REBASE: conflito de resposta do checklist — a última edição do técnico vale

Context:
CONFLICT numa resposta trava a inspeção inteira (o servidor responde DEPENDENCY_FAILED ao resto do lote) e era
reenviado igual para sempre. A causa observada no banco real foi a conta de versão do app (criar não incrementa).

Decision (escolhida pelo dono em 2026-10-21):
- Versão: resposta criada nasce em 0; só atualizações somam 1 (app e sobreposição local seguem isso).
- CONFLICT de INSPECTION_RESPONSE: o app lê a versão atual no servidor, refaz em ordem a base das edições pendentes
  do item com novo operationId e reenvia **uma vez** na mesma sincronização. Se conflitar de novo, ou se não der
  para ler a versão, fica CONFLICT para a próxima. RN-076 continua no servidor (inspeção aprovada recusa a edição).

Alternatives considered:
- CONFLICT com "Descartar" na aba Sincronização (perderia a edição do técnico).
- Só corrigir a conta de versão (o aparelho com entrada presa precisaria limpar os dados).

Impact:
Última gravação vence também contra edições de outro aparelho/supervisor no mesmo item — aceito para o MVP.

Status:
ACTIVE

---

### [2026-10-21] — SYNC-EVIDENCE-LINK: vínculo evidência↔resposta resolvido no mobile; recusa definitiva vira REJECTED

Context:
OFFLINE-FIRST-FINDINGS-2026-10-20 itens 2, 3 e 5. O sync identifica a resposta pelo snapshotId, mas o upload de
evidência exige o id da resposta no servidor, que o aparelho só conhece depois do push. Respostas e evidências
recusadas de vez eram reenviadas a cada sincronização. Encontrado durante a tarefa: o backend exige a evidência no
servidor para aceitar a conclusão (`InspectionExecutionService`, `MISSING_EVIDENCE_ON_NON_CONFORMING`), e o push
enviava a conclusão antes do upload das fotos.

Decision (escolhida pelo dono do projeto em 2026-10-21):
- Vínculo resolvido no mobile, sem mudar a API: o outbox de EVIDENCE guarda `inspectionItemId` (snapshotId) e
  descarta `responseId` `local-…`; no sync, depois do push, `GET /mobile/inspections/{id}` (uma vez por inspeção)
  traduz snapshotId → id da resposta. Resposta/NC da foto ainda no outbox → a foto espera (FAILED "Aguardando…");
  item sem resposta em lugar nenhum → sobe vinculada só à inspeção (comportamento anterior).
- Novo status `REJECTED` no outbox: push `REJECTED` e upload 4xx (exceto 401/408/429) são definitivos. A entrada sai
  de `getPendingEntries`/`countPendingEntries`, aparece em `getFailedEntries` e na aba Sincronização com o motivo e
  o botão "Descartar" (`discardOutboxEntry`, que apaga também a foto). `DEPENDENCY_FAILED` segue transitório (FAILED).
- Ordem do `syncPending`: push JSON sem conclusões → upload de evidências → push das conclusões (SUBMITTED); a
  conclusão de inspeção com foto ainda no aparelho fica PENDING para a próxima sincronização.
- O resumo (FE-M09) soma as fotos do outbox às evidências do servidor (`withPendingEvidences`).

Alternatives considered:
- Backend aceitar `inspectionItemSnapshotId` no upload — muda o contrato (openapi, controller, ITs).
- `responseId` gerado no aparelho, como no `openapi.yaml` — mudança mais ampla (PUT, payload de sync, migração).
- Descartar recusas automaticamente — o técnico perderia fotos sem perceber.

Impact:
Divergência que permanece registrada: `PUT /inspections/{id}/responses/{snapshotId}` usa snapshotId, não o id gerado
no dispositivo que `api-rest.md`/`openapi.yaml` descrevem. CONFLICT continua sendo reenviado (sem UI de resolução).

Status:
ACTIVE — complementa (não substitui) a decisão de 2026-10-20 sobre transições: `settleQueuedOperation` agora lê a
entrada por id (`getOutboxEntry`) e também trata `REJECTED` como recusa.

---

### [2026-10-20] — Transições de inspeção e NC no outbox: sem baseVersion; recusa definitiva sai do outbox

Context:
O backend recusa como conflito `baseVersion` diferente da versão atual. Iniciar e concluir offline em sequência
mudariam a versão da inspeção entre as duas operações; NC criada no aparelho não tem versão conhecida.

Decision:
- `INSPECTION` e `NON_CONFORMITY` vão no push com `baseVersion: null` (`VERSIONLESS_ENTITY_TYPES`, `sync-service.ts`).
  Transições já são validadas pela máquina de estados; edição de NC (PEND-06, fora do MVP) fica com a última gravação.
- Telas de iniciar/concluir/NC gravam no outbox e tentam sincronizar (`settleQueuedOperation`): recusa do servidor
  (FAILED/CONFLICT com mensagem) remove a operação do outbox e aparece na tela; falha de rede deixa pendente e a tela segue.
- A mensagem de recusa do push passa a ser gravada em `last_error`.

Status:
ACTIVE

---

### [2026-10-20] — SYNC-OUTBOX-EVIDENCE: evidência entra no outbox e sobe pelo endpoint multipart existente

Context:
Contrato §10.8/§11.3 e RN-047: capturar evidência é operação offline e o arquivo fica no aparelho até o upload
ser confirmado. A pendência dizia "requer backend" (entityType EVIDENCE no sync push).

Decision:
- Sem mudança no backend: a entrada EVIDENCE do outbox guarda `localUri` + metadados; o sync refaz o
  `POST /inspections/{id}/evidence` multipart com a mesma `idempotencyKey` (= id da entrada).
- Foto copiada para `Paths.document/evidence-pending/` (o cache pode ser limpo pelo sistema); apagada só após sucesso.
- Ordem: push JSON primeiro, evidências depois (vínculo com resposta/NC já existe no servidor).
- 409 `EVIDENCE_ALREADY_PROCESSED` = sucesso (o backend responde assim a chave repetida, não 200).
- A prévia não mostra mais rejeição do servidor; ela aparece na aba Sincronização.

Reason:
Endpoint já idempotente por chave (RN-068); multipart não cabe no push JSON. Menor mudança que cumpre a spec.

Alternatives considered:
- `entityType: EVIDENCE` no `/mobile/sync/push` com arquivo em base64: payload enorme e mudança de contrato.

Status:
ACTIVE

---

### [2026-10-20] — TECH-PLACE-READ: técnico lê cliente/local/equipamento por id, só no próprio escopo

Context:
Contra a API real, o detalhe e a lista de inspeções do mobile mostravam 403 em
`GET /clients/{id}`, `/sites/{id}` e `/equipment/{id}` para o técnico. Divergência
documental: `aplicativo-mobile.md` exige exibir cliente, local e equipamento ao técnico,
mas `contrato-backend-frontend.md` §3.4 restringia a leitura a ADMIN/SUPERVISOR e
`InspectionDetail` só traz os ids. O mock não checava perfil e escondia o problema.

Decision (escolha do dono do projeto entre duas opções apresentadas):
- Os três `GET /{id}` aceitam TECHNICIAN; o service devolve 403 (`AccessDeniedException`)
  se não existir inspeção atribuída ao técnico que referencie aquele registro
  (`InspectionRepository.existsByTechnicianIdAnd{Client,Site,Equipment}Id`), em qualquer estado.
- Equipamento: escopo pelo `equipment_id` da inspeção, não pelo local (mais estrito que o
  `by-qr`, que usa o local e só estados não terminais).
- Listagens e combos encadeados continuam só ADMIN/SUPERVISOR.

Reason:
RN-004 (técnico consulta só o que é das inspeções atribuídas a ele). Mudança mínima: o mobile
já chamava esses endpoints e não precisou mudar.

Alternatives considered:
- Embutir resumo (nome do cliente, local com endereço, equipamento) em `/mobile/inspections`
  e `/mobile/inspections/{id}`: uma requisição só e melhor para offline, mas exige mudar
  contrato, `shared/`, backend e mobile. Não escolhida; continua sendo a evolução natural se
  o N+1 de requisições pesar.

Impact:
`contrato-backend-frontend.md` §3.4 e `openapi.yaml` atualizados. O mobile continua fazendo
uma requisição por cliente/local/equipamento (pendência "nomes buscados um a um" permanece).

Status:
ACTIVE

---

### [2026-10-20] — CORS-CONFIG: backend aceita só origens de `CORS_ALLOWED_ORIGINS`

Context:
O preview web do mobile (`expo start --web`, origem `http://localhost:8081`) era
bloqueado pelo navegador ao chamar a API real (8090): o backend não tinha CORS.
O proxy do `ng serve` (INT-011) resolvia só o web, e só em dev.

Decision:
- `SecurityConfig` habilita `.cors()` com um `CorsConfigurationSource` alimentado por
  `CorsProperties` (`fieldops.security.cors.allowed-origins` ← `CORS_ALLOWED_ORIGINS`,
  lista separada por vírgula). Padrão de dev: `http://localhost:4200,http://localhost:8081`.
- Métodos GET/POST/PUT/PATCH/DELETE/OPTIONS; cabeçalhos `Authorization`, `Content-Type`,
  `Accept`; **sem** `allowCredentials` (autenticação é Bearer, não cookie); `maxAge` 3600 s.
- Origem fora da lista: preflight recebe 403 e nenhum `Access-Control-Allow-Origin`.

Reason:
Cumpre `arquitetura.md` §11.10 ("CORS somente para origens autorizadas") e
`plano-implementacao-backend.md` §5.5, que já previam exatamente essa variável.

Alternatives considered:
- Proxy no Metro/Expo: não existe mecanismo equivalente ao do `ng serve` sem config extra, e
  não resolve produção.
- `allowedOrigins("*")`: viola §11.10.

Impact:
O proxy do web (INT-011) continua funcionando e não é mais obrigatório. Em produção, defina
`CORS_ALLOWED_ORIGINS` com a origem publicada do web. App nativo não é afetado (CORS é só do navegador).
Supersede parcialmente a alternativa descartada "CORS no backend" da decisão INT-011 de 2026-10-05.

Status:
ACTIVE

Update (2026-10-20, a pedido do dono do projeto — "libere o CORS para qualquer ip"):
- No perfil `local`, `fieldops.security.cors.allowed-origins` passa a `${CORS_ALLOWED_ORIGINS:*}`
  (`application-local.yml`): qualquer origem é aceita em desenvolvimento, inclusive IPs da rede.
- `SecurityConfig` usa `setAllowedOriginPatterns` (aceita `*` e padrões como `http://192.168.*:*`;
  ecoa a origem em vez de devolver `*`). Sem credenciais, então `*` não expõe cookies.
- Fora do perfil local continua a lista restrita de `application.yml` (§11.10), coberta por
  `RestrictedCorsConfigurationIT`. Antes de qualquer deploy, não ative o perfil `local`.

---

### [2026-10-13] — Mobile em dev usa `.env` com IP da máquina; DB_PORT=5433 (não 5432)

Context:
O `.env` na raiz do projeto define `DB_PORT=5433`. O `docker-compose.yml` usa
`${DB_PORT:-5432}:5432`, então o PostgreSQL é exposto na porta **5433** do host, não 5432.
Ao tentar subir o backend com `DB_URL=jdbc:postgresql://localhost:5432/fieldops` o
Spring Boot falha com "password authentication failed" (a porta 5432 não está mapeada).
Para rodar o mobile contra a API real, não há script equivalente ao `start:api` do web —
é necessário criar `mobile/.env` com as variáveis corretas.

Decision:
Backend: usar `DB_URL=jdbc:postgresql://localhost:5433/fieldops` (porta 5433).
O `DB_URL` no `.env` raiz usa template shell e não é auto-expandido — preferir literais
na linha de comando.

Mobile: criar `mobile/.env` com:
- `EXPO_PUBLIC_API_MOCK=false`
- Dispositivo físico: `EXPO_PUBLIC_API_BASE_URL=http://<IP_DA_MAQUINA>:8090/api/v1`
- Emulador Android: `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8090/api/v1`
- Web preview: `EXPO_PUBLIC_API_BASE_URL=http://localhost:8090/api/v1`

Reason:
`DB_PORT=5433` evita conflito com PostgreSQL local na porta padrão (5432). Não é óbvio
e causou falha de autenticação ao tentar a porta padrão. Registrado para evitar a mesma
perda de tempo em sessões futuras.

Alternatives considered:
Mudar `DB_PORT` para 5432 — rejeitado; pode conflitar com instâncias locais.

Impact:
Toda sessão que sobe o backend manualmente precisa usar a porta 5433.
O `docker compose up -d` não requer atenção especial — lê o `.env` automaticamente.

Status:
ACTIVE

---

### [2026-11-01] — a lista de clientes abre os locais no contexto do cliente

Context:
FE-W05 exige que ADMIN e SUPERVISOR possam acessar os locais de um cliente.
FE-W08 já interpreta `clientId` na query string para filtrar sua lista.

Decision:
Expor a ação somente leitura “Ver locais” para ambos os perfis e navegar para
`/sites?clientId=<id>`. As ações de criar, editar e alterar status continuam
visíveis somente a ADMIN.

Reason:
Reutiliza a lista e os filtros existentes, mantendo a autorização documentada
sem criar rota ou endpoint adicional.

Impact:
O SUPERVISOR pode consultar locais pelo cliente; não ganha permissão de escrita.

Status:
ACTIVE

---

### [2026-10-05] — INT-011: web em dev fala com a API real via proxy do `ng serve`, não via CORS

Context:
Sem proxy e sem CORS (F16), nenhuma tela web alcançava o backend em dev. Além disso, o padrão `mockApi: true` não tem mock de `/auth`, então nem o mock era utilizável.

Decision:
- Nova configuração `api` (build e serve) no `web/angular.json`: `environment.api.ts` com `mockApi: false` e `proxy.conf.json` (`/api/v1` → `http://localhost:8090`).
- Script `npm run start:api`.
- `npm start` (mock) não muda.

Reason:
Não toca o backend nem a segurança. A `apiBaseUrl` relativa já pressupunha um proxy. Quem usa o mock não é afetado.

Alternatives considered:
- CORS no backend: muda a segurança sem necessidade em dev.
- Trocar o padrão de `development` para `mockApi: false`: quebraria quem depende do mock.

Impact:
Integrações web passam a ser validáveis de ponta a ponta com `start:api`. Para produção continua valendo a mesma origem ou um proxy reverso (fora de escopo).

Status:
ACTIVE

---

### [2026-10-05] — INT-011: login web com mensagem única para 401 e técnico sem área administrativa

Context:
O backend responde 401 `UNAUTHORIZED` com `message` em inglês e distinto para conta inativa ou bloqueada (D22). O web exibia esse texto cru. TECHNICIAN conseguia logar no web, mas ficava preso: o guard negava, o botão ficava em "Entrando…" e o `guestGuard` entrava em laço.

Decision:
1. 401 e 400 exibem sempre "E-mail ou senha inválidos." (telas-frontend §7.3; AC-AUTH: não revelar se o e-mail existe).
2. Status 0 exibe a mensagem de rede, e os demais erros "Não foi possível entrar agora…".
3. Perfil sem rota administrativa (`defaultRouteFor` → `/login`) recebe uma mensagem explicativa e tem a sessão **local** descartada (`AuthService.clearSession()`, agora público), sem chamar `/auth/logout`.
4. O `guestGuard` libera `/login` para esse perfil.

Reason:
Atende FE-W01 ("redireciona por perfil", "mensagem única") sem mudar o backend.

Alternatives considered:
- Mapear o texto do backend para orientar "conta inativa" (AC-AUTH, cenário inativo): fica para a decisão D22, porque revelaria que o e-mail existe.
- Chamar `/auth/logout` para o técnico: desnecessário, porque a sessão nunca chegou a ser usada no web e o token expira em 900 s.

Impact:
A orientação específica para conta inativa continua pendente (D22).

Status:
ACTIVE

---

### [2026-10-05] — INT-011: identidade após F5 vem de `GET /auth/me` quando o refresh não traz `user`

Context:
`RefreshTokenResponse` não tem `user`. O web guarda só o refresh token (`sessionStorage`), então após um F5 o store fica vazio e o `refreshToken()` encerrava a sessão. O teste existente mascarava o problema, porque mockava o refresh **com** `user`.

Decision:
Quando o refresh não traz `user` e o store não tem um, o web chama `GET /auth/me` com `skipAuth()` e `Authorization: Bearer <token novo>` explícito, e guarda só `{id, name, email, role}`.

Reason:
Usa um contrato que já existe e não amplia o que é persistido em storage (`arquitetura.md` §11.10). O `skipAuth()` evita que um 401 no `/auth/me` reentre na renovação em andamento, o que faria as duas esperarem uma pela outra.

Alternatives considered:
- Persistir o usuário em `sessionStorage`: mais dado exposto em storage.
- Incluir `user` no refresh do backend: mudança de contrato sem necessidade.

Impact:
Uma chamada a mais por F5. Se o backend um dia devolver `user` no refresh, o código já usa esse valor.

Status:
ACTIVE

---

### [2026-09-27] — Substituição de MinIO por adobe/s3mock no docker-compose

Context:
`docker compose up -d` falhava com `401 UNAUTHORIZED` ao tentar baixar
`quay.io/minio/minio:latest`. A imagem oficial do MinIO no Docker Hub
(`minio/minio:latest`) também retorna `pull access denied — repository
does not exist`. Ambos os registries requerem autenticação que não está
configurada no ambiente de desenvolvimento.

Decision:
Substituir o serviço `evidence-storage` por `adobe/s3mock:latest`, que é
acessível publicamente e compatível com S3 (aceita `forcePathStyle=true`).

Configuração relevante:
- Porta interna: 9090 (HTTP), mapeada para a porta externa `9000` via `EVIDENCE_STORAGE_PORT`.
- Nenhuma mudança necessária na `application.yml` do backend — `EVIDENCE_STORAGE_ENDPOINT`
  continua apontando para `http://localhost:9000`.
- Env var para criação automática do bucket:
  `COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS` (prefixo `com.adobe.testing.s3mock.store.*`
  confirmado inspecionando `application.properties` dentro da imagem).
- Healthcheck: `wget -q --spider http://localhost:9090/` (GET / = ListBuckets, 200 OK).
- s3mock NÃO autentica credenciais — aceita qualquer `accessKey`/`secretKey`.
  Variáveis `EVIDENCE_STORAGE_ACCESS_KEY` e `EVIDENCE_STORAGE_SECRET_KEY` continuam no
  `.env.example` para uso futuro com um serviço real em produção.

Reason:
Imagens MinIO requerem autenticação em registry. adobe/s3mock é leve,
S3-compatível e de acesso público.

Alternatives considered:
- `localstack/localstack:latest` — também acessível publicamente, mas requer configuração
  mais complexa e não tem bucket auto-criação simples.
- `bitnami/minio:latest` — não encontrado no Docker Hub.

Impact:
**Dados de evidência são efêmeros** — o `evidence-storage` usa diretório temp
interno; dados são perdidos ao reiniciar o container. Aceitável em dev. Para
persistir dados entre restarts em dev, fazer `docker commit` ou adicionar um
volume com permissão de escrita para o usuário `cnb` (UID 1000).
Removed: `fieldops_evidence_data` named volume (era o volume do MinIO).

Status:
ACTIVE

---

### [2026-09-22] — Persistent cross-session project memory (`CLAUDE.md` + `project-state/`)

Context:
Project context (working rules, audit findings, backlog, rationale for past
choices) previously lived only in individual Claude Code chat sessions. A
full backend audit had just been produced (2026-09-22) but its only copy was
a session-scratchpad file, which is ephemeral and not part of the repository.

Decision:
Adopt `CLAUDE.md` at the repo root as the permanent working manual (source-
of-truth hierarchy, methodology, TDD/scope/git rules, session
startup/completion protocols), and `project-state/` as the durable store for
audit results, backlog, progress, and decisions.

Reason:
Explicit request to stop depending exclusively on conversation history for
continuity across sessions/machines.

Alternatives considered:
Keeping the audit only in `./docs/**` was rejected — `docs/**` documents
*required* behavior (source of truth for requirements), not *findings about
current implementation state*, which is a different kind of information and
would conflate the two if merged.

Impact:
Future sessions must read `project-state/*` before starting non-trivial work
(see `CLAUDE.md` §4/§12), and must update it at task completion (`CLAUDE.md`
§11).

Status:
ACTIVE

---

### [2026-09-27] — ITORDER-001: Pre-existing full-suite IT ordering failures

Context:
Running `./mvnw verify` (all IT classes in sequence) produces FK violations in
three test classes when a previous class leaves records referencing shared tables.
Observed failures:
- `EquipmentControllerIT.setUp()`: `inspection_templates_created_by_fkey` FK
  violation when `userRepository.deleteAll()` runs after `InspectionTemplateControllerIT`
  left templates with `created_by` pointing to users.
- `SiteControllerIT.setUp()`: same `inspection_templates_created_by_fkey` FK
  violation caused by `InspectionSchedulingControllerIT` leaving templates in DB.
- `MobileInspectionControllerIT`: 2 assertion failures even in isolation (pre-existing
  test logic issue unrelated to ordering).

Decision:
Accept as known limitations. All affected classes pass in isolation and in
sub-group runs. Do not use `./mvnw verify` alone as the pass/fail gate —
use targeted isolation runs for classes under development.

Reason:
Fixing requires adding `JdbcTemplate` TRUNCATE CASCADE to each affected setUp().
This is orthogonal to current BF work; tracked here for a dedicated cleanup task.

Alternatives considered:
Shared `@BeforeAll` with full-schema TRUNCATE CASCADE — rejected as too broad.

Impact:
Full `./mvnw verify` shows false negatives for `EquipmentControllerIT` and
`SiteControllerIT`. CI should use targeted per-package IT runs.

Status:
~~ACTIVE (pending cleanup task)~~ — **RESOLVED 2026-09-30** (branch `fix/mobile-inspection-it`).

Resolution (2026-09-30):
- `MobileInspectionControllerIT` (2 failures in isolation): not a production bug — the
  mobile DTOs correctly omit `snapshotId` (contract §4.2), but the tests asserted
  `extractingPath("...snapshotId").isNull()`, which always fails when the path is absent.
  Replaced by `hasPath(inspectionItemId)` guard + `doesNotHavePath(snapshotId)`.
- `SiteControllerIT` (17 errors in the full suite): `setUp()` now starts with
  `TRUNCATE TABLE users CASCADE` (clears templates/inspections/children left by other
  classes; `inspections` is the only outside table referencing clients/sites/equipment and
  it always cascades from `users`), and a new `@AfterEach` removes the equipment/sites it
  creates — without it, `SyncPullControllerIT`/`SyncPushControllerIT` (next alphabetically)
  failed with `equipment_site_id_fkey` (17 errors), masked before because `SiteControllerIT`
  never got past `setUp()`.
- `EquipmentControllerIT` was already fixed by PEND-04's `@AfterEach`.
- Result: full `./mvnw verify` GREEN — unit 50/50, IT 263/263, 0 failures/errors.
  "Do not use `./mvnw verify` alone as the gate" no longer applies.

Residual risk (accepted): `TRUNCATE` in a `@BeforeEach` takes ACCESS EXCLUSIVE locks —
fine because failsafe runs IT classes serially (no parallel config in `pom.xml`); revisit
if parallel test execution is ever enabled. Most IT classes still only clean up in
`setUp()`; a shared cleanup base class would be the structural fix (not done — scope).
A future table referencing clients/sites/equipment without referencing `users` would
reintroduce FK failures in `SiteControllerIT.setUp()`.

---

### [2026-09-30] — Sync push: per-operation transactions owned by the sync service (RN-070)

Context:
Domain services called from `processOne` joined its transaction; any domain exception marked it
rollback-only and the whole `/mobile/sync/push` returned 500 (`UnexpectedRollbackException`).
BF-002 and NC-APPROVED-LOCK had patched individual service methods with `noRollbackFor`.

Decision:
The sync service owns the transaction boundaries: `processOne` is non-transactional;
`applyAndRecord` (REQUIRES_NEW) commits the domain change together with its `sync_operations` record;
on a domain exception that transaction rolls back fully and `recordOutcome` (REQUIRES_NEW) records
the REJECTED/CONFLICT outcome. `push()` is non-transactional (one connection at a time).

Reason:
Atomicity of change + idempotency record (RN-067/068), no partial writes on failure, failure isolation
per operation (RN-070), and no need for `noRollbackFor` on every domain method.

Alternatives considered:
`noRollbackFor` on every sync-called domain method — rejected (scattered, commits partial writes).
Inner REQUIRES_NEW only for the domain change, record in `processOne`'s tx — rejected after review:
change and record were no longer atomic, and a push held up to 3 connections.

Impact:
New domain services called by sync need no transaction tweaks. `Outcome` is a public nested record.

Status:
ACTIVE

---

### [2026-09-30] — Mobile Jest: `lucide-react-native` mapped to its CJS build

Context:
`jest-expo` resolves `lucide-react-native` through the `react-native` export condition to an ESM
`.mjs` file that Jest does not transform → `inspections-screen.test.tsx` failed to load since `cdb7c5b`.

Decision:
Jest-only `moduleNameMapper` `^lucide-react-native$` → `node_modules/lucide-react-native/dist/cjs/lucide-react-native.js`
(the package's own `main`/`exports.require`). Metro/runtime unchanged.

Reason:
Single bare import in the codebase; deterministic and fast; a future dist-layout change fails loudly.

Alternatives considered:
Extending `transformIgnorePatterns` (covers subpath imports, exercises the real ESM) — rejected for
now: must replicate the jest-expo default allowlist regex and transform `.mjs` on every run.

Impact:
A future subpath import (`lucide-react-native/icons/...`) would bypass the mapper and fail the
same way — extend the mapper or switch to `transformIgnorePatterns` then.

Status:
ACTIVE

---

### [2026-09-30] — Technician ownership: 403 for another technician's resource, 404 only when absent

Context:
AUTHZ-BOUNDARY added RN-004 ownership checks to evidence and non-conformity endpoints (and the
NC sync path). Returning 403 for an existing-but-not-yours id and 404 for a non-existent one lets
a technician learn whether a UUID exists.

Decision:
Keep 403 vs 404 (existence first, then ownership), consistent with the pre-existing
`getInspectionForTechnician`, `EvidenceService.delete`, `start/submit` and AC-SECURITY tests
("técnico não acessa inspeção de outro técnico pela URL" → 403). On evidence upload, ownership
(403) is checked before the APPROVED read-only rule (409) so state is not leaked (PEND-05).

Reason:
Ids are random UUIDs (not enumerable); `criterios-de-aceitacao`/test-plan expect 403; changing
to 404 everywhere would be a separate, codebase-wide contract change.

Alternatives considered:
404 for "not yours" (hides existence) — rejected for now; revisit with RN-005 supervisor scoping.

Impact:
Denials never include resource data (asserted in `AuthorizationBoundaryIT`).

Status:
ACTIVE

---

### [2026-09-30] — 405 Method Not Allowed documented and returned with `Allow`

Context:
`HttpRequestMethodNotSupportedException` fell into the catch-all → 500 (logged at ERROR).
405 was not in `api-rest.md` §12.3, so it was deferred pending a doc decision (ERR-HANDLER).

Decision:
User decided (2026-09-30) to document 405 and return it for every method not allowed on a
route. Added to `api-rest.md` §12.3 and `contrato-backend-frontend.md` §5.2; handler returns
405 `METHOD_NOT_ALLOWED` with the §12.2 body and the `Allow` header.

Reason:
RFC 9110 §15.5.6 requires `Allow` on 405; 500 is reserved for unforeseen failures (§12.3).

Alternatives considered:
Omitting `Allow` to hide supported methods — rejected: anonymous callers get 401 before
method matching (except `permitAll` routes, whose methods are already public in swagger).

Impact:
Clients get a deterministic 405 instead of 500; no OpenAPI change (undeclared methods).

Status:
ACTIVE

---

### [2026-09-27] — BF-005: Section/item builder blocked by data model gap

Context:
`TemplateSection` belongs to `TemplateVersion` (FK `template_version_id`), not
to `InspectionTemplate`. A section/item builder needs somewhere to store draft
sections before publish. There is no "draft sections" table — any section
written must be attached to a version, but a version is only created at publish
time. The current publish flow (`POST /templates/{id}/publish`) receives all
sections in one batch inside the publish request body.

Decision:
Defer section/item builder endpoints (`POST/PUT .../sections`, etc.) until a
product decision is made on the mechanism. Two options:
(a) Add a `draft_sections` table or shadow `template_sections` rows flagged
    `draft = true` attached to the `InspectionTemplate` directly.
(b) Introduce a `POST /inspection-templates/{id}/versions/draft` endpoint that
    creates a `TemplateVersion` in `DRAFT` status, allowing sections to be
    attached incrementally before a final `PUBLISH` action promotes it to
    `ACTIVE`.

Reason:
Implementing the builder before the data model is resolved risks creating a
DB migration that has to be reversed. This is a product architecture decision,
not a coding decision.

Alternatives considered:
Reuse the publish payload approach (already in `PublishTemplateRequest`). This
doesn't require new endpoints but changes the UX pattern from incremental-build
to batch-submit.

Impact:
BF-005 status remains PARTIAL. The web's `listDraftSections`, `createSection`,
`updateSection`, `createItem`, `updateItem` calls (`resources.ts`) will return
404 until this is resolved.

Status:
SUPERSEDED (2026-09-29) — product decision taken: option (b). See
"BF-005: builder over a DRAFT TemplateVersion" below.

---

### [2026-09-29] — BF-005: builder over a DRAFT TemplateVersion

Context:
The block recorded above (2026-09-27) needed a product decision on where draft
sections live. The user chose option (b) on 2026-09-29.

Decision:
- `inspection_template_versions.status` (`DRAFT`/`PUBLISHED`, V14). The builder
  routes (`POST/PUT .../sections`, `POST .../sections/{id}/items`,
  `PUT .../items/{id}`) write into the template's single DRAFT version, created
  lazily on the first builder write (partial unique index: one draft per template).
- RN-020: when the template already has an active version, the new draft starts
  as a copy of the active structure (sections + items).
- `POST .../publish` **without body** (openapi contract) promotes the draft:
  number = max+1, becomes active, previous active is deactivated (BF-001 rule).
  Requires ≥1 section and ≥1 item (RN-015/016 → 422).
- Draft `version_number` is the fixed placeholder `0` (never used by a
  published version), so draft and legacy publish never collide or leave gaps.
- The legacy `POST .../publish` **with** `{"sections":[...]}` body is kept
  (existing tests/clients), but returns 409 `TEMPLATE_DRAFT_IN_PROGRESS` while a
  draft is open — otherwise the open draft would silently overwrite the legacy
  structure on the next publish (ECC java-reviewer H2).
- Drafts are not exposed as versions: excluded from `GET .../versions`,
  404 on `GET /inspection-template-versions/{id}`, and `POST /inspections`
  with a draft `templateVersionId` → 422 `TEMPLATE_VERSION_NOT_PUBLISHED`.
- INACTIVE templates: every builder write and draft publish → 409
  `TEMPLATE_NOT_EDITABLE` (ECC java-reviewer H1).
- `GET /inspection-templates/{id}/sections` (already consumed by web
  `listDraftSections`) returns the draft structure, empty list without draft;
  added to `openapi.yaml` and `docs/api-rest.md` §12.9.

Reason:
Reuses the existing `TemplateSection → TemplateVersion` FK (no parallel
draft tables) and matches the openapi wording "seção na versão em rascunho".

Alternatives considered:
(a) separate draft tables attached to `InspectionTemplate` — rejected by the
user (duplicated structure, copy step on publish).
Delete the open draft on legacy publish — rejected: silent data loss.

Impact:
Web builder calls stop returning 404. Concurrency: races on draft creation,
display_order and publish map to 409 (`DataIntegrityViolationException` /
optimistic lock), not 500; no pessimistic lock was added (follow-up in
`pending-features.md`).

Status:
ACTIVE

---

### [2026-09-27] — N+1 lazy-init pattern in TemplateService (pre-existing, deferred)

Context:
`TemplateService.listVersions()` and `getActiveVersion()` initialize lazy
section/item collections within the transaction by calling `.size()` in a loop:
```java
versions.forEach(v -> v.getSections().forEach(s -> s.getItems().size()));
```
For `listVersions` this is 1 + (page_size * N_sections) + (page_size * N_sections * N_items)
queries per request — a two-level N+1. For `getActiveVersion` and `getVersion`
(single version), the N+1 is bounded and low-risk in practice.
The `findByIdWithSectionsAndItems` pre-existing query causes `MultipleBagFetchException`
(JOIN FETCH two `@OneToMany` simultaneously), so `findById()` + lazy init was used.

Decision:
Accept the N+1 pattern for this sprint. Fixing requires `@EntityGraph` (sections
only) + a second IN-batch query for items. Belongs in a dedicated performance sprint.

Reason:
Template versions are low-volume (typically 1–10 per template). Impact is minimal.

Status:
ACTIVE (pending performance sprint)

---

### [2026-09-28] — PEND-04: QR scope non-terminal statuses (RN-063)

Context:
`EquipmentService.getByQrCode()` (PEND-04) blocks TECHNICIAN access to equipment
unless they have a non-terminal inspection for the equipment's site.
`TERMINAL_STATUSES = {APPROVED, REJECTED, CANCELED}`. The ECC reviewer (H-02)
raised whether `SUBMITTED` and `UNDER_REVIEW` should also be terminal.

Decision:
Treat `SUBMITTED` and `UNDER_REVIEW` as **non-terminal** for the QR scope check.
Technicians retain access during the review phase.

Reason:
The technician may need to return to the site during supervisor review (e.g.,
to provide clarifying evidence). Revoking mobile access at submit would block
legitimate re-visits. `contrato-backend-frontend.md` PEND-04 marks the scope
boundary as `[A DEFINIR]`; this decision fills the gap.

Impact:
Scope revoked only when inspection reaches `APPROVED`, `REJECTED`, or `CANCELED`.

Status:
ACTIVE

---

### [2026-09-28] — PEND-04: AccessDeniedException from service layer (H-01 ECC)

Context:
`EquipmentService.getByQrCode()` throws `AccessDeniedException` from inside a
`@Transactional(readOnly = true)` service method. ECC reviewer raised that this
creates implicit coupling between `GlobalExceptionHandler.handleAccessDenied`
(MVC dispatch path) and `JsonAccessDeniedHandler` (filter-chain path).

Decision:
Accept the pattern. Identical to `EvidenceService.delete()` (PEND-05).
Both handlers produce the same JSON shape (403/FORBIDDEN).

Reason:
Changing requires a new exception class + `GlobalExceptionHandler` handler —
out of scope for PEND-04. Integration test confirms the correct 403 response.

Impact:
Consistent with existing codebase patterns. Low risk while both handlers remain
aligned.

Status:
ACTIVE

---

### [2026-09-28] — PEND-04: Missing @Size on @PathVariable qrCode (H-03 ECC)

Context:
`GET /equipment/by-qr/{qrCode}` accepts an unconstrained String path variable.
DB column is `VARCHAR(100)`. No SQL injection risk (parameterized). Adding
`@Size(max=100)` with `@Validated` requires a `ConstraintViolationException`
handler in `GlobalExceptionHandler` (absent). Codebase-wide gap — all
`@PathVariable String` parameters lack constraints.

Decision:
Defer to a dedicated input-hardening sprint. Add `ConstraintViolationException`
handler + `@Size` annotations across all String @PathVariable endpoints together.

Status:
SUPERSEDED (2026-09-29) — implemented in branch `fix/pathvariable-size-validation`.
Two premises above were wrong when checked against the code:
- Scope: `qrCode` is the **only** `@PathVariable String` in the backend (all other
  path variables are `UUID`, already 400 via `MethodArgumentTypeMismatchException`
  since ERR-HANDLER). Not codebase-wide.
- Exception: on Spring Framework 7 a constraint on a controller parameter (no
  `@Validated`) is enforced by built-in MVC method validation, which raises
  `HandlerMethodValidationException` — not `ConstraintViolationException` (observed
  in the RED run). The handler added is for `HandlerMethodValidationException`
  (400 `VALIDATION_ERROR` + `fieldErrors`); no `ConstraintViolationException`
  handler was added (nothing in the codebase raises it — no `@Validated`).
`@Size(max = 100)` on `qrCode` matches `equipment.qr_code VARCHAR(100)` and
`EquipmentCreateRequest.qrCode`.

---

The entries below are decisions already recorded in `ESTADO-DO-PROJETO.md`
§11 (dated 2026-08-18, web/mobile side) prior to this persistence mechanism
being set up. They are reproduced here, not invented, so they survive even
if that document is later archived or found stale (it is already known to
be stale regarding backend existence — see `progress.md`, Historical Note).
Where the source document didn't specify alternatives considered, that field
says so explicitly rather than guessing.

### [2026-08-18] — Shared data contract and mock dataset in `shared/`

Context:
`UserRole` and related domain types were declared independently in both
`mobile/` and `web/`, with nothing guaranteeing they stayed in sync.

Decision:
Move the contract and the fictitious/mock dataset into a single
TypeScript-only `shared/` package consumed by both clients.

Reason:
Single source of truth for domain types and demo data across two otherwise
independent npm projects.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
Mobile re-exports the contract via `@/models` (no screen changed); web
re-exports it in `core/models/domain.ts`. Both `metro.config.js` (mobile)
and `tsconfig.json` `paths` (web) had to be configured to see `shared/`.

Status:
ACTIVE

---

### [2026-08-18] — Web access token kept in memory only, refresh token in `sessionStorage`

Context:
Token storage strategy for the Angular web client.

Decision:
Keep the access token only in memory; persist the refresh token in
`sessionStorage`.

Reason:
Documented as following `arquitetura.md` §11.10; an F5 reload is recovered
via the refresh token.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
A hard reload always requires a silent refresh; the access token is never
persisted to disk-backed storage.

Status:
ACTIVE

---

### [2026-08-18] — Domain services as abstract classes (mock/HTTP swap) on web

Context:
Web needs to run against both a fictitious backend and the real API without
touching component code.

Decision:
Each of the eight domain resources (users, clients, sites, equipment,
templates, inspections, non-conformities, dashboard) is modeled as an
abstract class serving as both contract and DI token, with two
implementations: HTTP and mock.

Reason:
Swapping mock↔HTTP should not require touching any component.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
`provideResources()` picks the implementation based on `environment.mockApi`.

Status:
ACTIVE

---

### [2026-08-18] — Auth guard does not redirect on HTTP 403

Context:
Behavior of the web route guard when a request is forbidden vs. unauthorized.

Decision:
On 403, warn and block in place; do not redirect to another protected route.

Reason:
Redirecting to another protected route on a 403 risks a redirect loop.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
403 handling is visually different from 401 handling (which does redirect to
login).

Status:
ACTIVE

---

### [2026-08-18] — Angular Material chosen over PrimeNG for web UI

Context:
Component library choice for the Angular admin interface.

Decision:
Use Angular Material 21.

Reason:
PrimeNG 22 requires Angular 22; the project is pinned to Angular 21 (Node
version constraints — see `web/src/app/shared/components/README.md` per
`ESTADO-DO-PROJETO.md`).

Alternatives considered:
PrimeNG 22 (rejected due to the Angular-version requirement).

Impact:
Web UI components are built on Angular Material's API/theming.

Status:
ACTIVE

---

### [2026-08-18] — Custom design system on mobile (not a component library)

Context:
Mobile app already had an established visual language.

Decision:
Keep a bespoke design system (`mobile/src/design-system/`: dark palette,
48px touch targets, tokens/components) rather than adopting a third-party
RN component library.

Reason:
The app already had palette, fonts, and components in active use.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
Mobile UI work should extend `design-system/`, not introduce a parallel
component library.

Status:
ACTIVE

---

### [2026-08-18] — Non-conformity description required regardless of severity

Context:
Whether NC description is optional for low-severity non-conformities.

Decision:
Require a description on every non-conformity, regardless of severity.

Reason:
The contract requires it for any severity.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
No severity-based exception exists in either the mock or the intended
backend contract.

Status:
ACTIVE

---

### [2026-08-18] — 500ms debounce on checklist response input

Context:
Frequency of write calls while a technician types a checklist observation.

Decision:
Debounce checklist input by 500ms before persisting.

Reason:
Without it, every keystroke would trigger a `PUT` request.

Alternatives considered:
Não especificado no relatório disponível.

Impact:
Relevant to BF-002 (lock responses after submit/approval): the debounce
timer must be considered when reasoning about the last write racing a status
change.

Status:
ACTIVE

---

### [2026-09-27] — BF-001: INACTIVE template re-publish behavior is undocumented

Context:
BF-001 removed the `status != DRAFT` guard from `TemplateService.publish()`. The
`TemplateStatus` enum has three values: `DRAFT`, `ACTIVE`, `INACTIVE`. The previous
guard blocked ACTIVE and INACTIVE equally. After BF-001, INACTIVE templates can also
be re-published (they will become ACTIVE with a new version).

Decision:
Accept this behavior implicitly for now. No guard for INACTIVE has been added.
`criterios-de-aceitacao.md` §17.5, RN-018–RN-022, and UC-04 are all silent on whether
re-publishing an INACTIVE template is permitted. The behavior is by omission, not by
explicit design.

Reason:
The acceptance criterion ("alterar modelo já utilizado → nova versão criada") is silent
on INACTIVE. Adding a guard without a documented requirement would be speculative.

Alternatives considered:
Add `if (template.getStatus() == INACTIVE) { throw ... }` — rejected because no
requirement mandates it; deferred until product explicitly prohibits it.

Impact:
If in the future it is decided that INACTIVE templates must not be re-published, add
the guard in `TemplateService.publish()` and a test for the 422 response.

Status:
ACTIVE (pending product clarification if INACTIVE re-publish should be blocked)

---

### [2026-09-27] — BF-001: TemplateVersionControllerIT has same FK ordering risk as InspectionTemplateControllerIT

Context:
`InspectionTemplateControllerIT.setUp()` was updated (BF-001) to use
`jdbcTemplate.execute("TRUNCATE TABLE inspection_template_versions CASCADE")` to avoid
FK violations when inspection-creating IT classes leave data behind. The same risk exists
in `TemplateVersionControllerIT.setUp()` (which uses `versionRepository.deleteAll()` first
without the cascade truncation). The fix was not applied to `TemplateVersionControllerIT`
because it is outside BF-001 scope and the class has been passing in isolation.

Decision:
Defer the fix to `TemplateVersionControllerIT` to a dedicated test-hygiene task.

Reason:
BF-001 scope discipline — only the file modified by this BF should be corrected here.
`TemplateVersionControllerIT` has been passing in practice (7/7 GREEN); the FK violation
would only manifest in full `./mvnw verify` if an inspection-creating IT class runs just
before it.

Impact:
If `./mvnw verify` non-deterministically fails with FK violations in
`TemplateVersionControllerIT.setUp()`, apply the same TRUNCATE CASCADE pattern used in
`InspectionTemplateControllerIT`.

Status:
ACTIVE (known risk, deferred)

---

### [2026-09-26] — Integração ECC × FieldOps: papel, perfil e governança

Context:
O plugin Everything Claude Code (ECC) foi instalado em 2026-09-26. Antes de
qualquer configuração, foram realizadas duas etapas analíticas (Auditoria de
Reconciliação e Desenho da Configuração) para garantir compatibilidade com o
workflow existente do FieldOps.

Decision:
Manter o ECC no perfil `standard` com a configuração padrão instalada.
Nenhum hook adicional foi ativado. Nenhum hook existente foi desativado.
O perfil `standard` é a configuração-alvo definitiva para o FieldOps.

Modelo de responsabilidades e precedência entre as camadas do projeto
(cada camada tem função distinta; não formam uma hierarquia linear única):

- `docs/` — fonte normativa de requisitos, regras de negócio, fluxos e
  comportamento esperado. Define o que o sistema DEVE fazer. Alterações
  exigem evidência e justificativa formal.
- `CLAUDE.md` — fonte operacional de metodologia, workflow, TDD, Git e
  protocolos de sessão. Define como o agente deve trabalhar.
- `project-state/` — fonte de contexto persistente. Registra estado atual,
  decisões técnicas, progresso e pendências.
- Código / Testes / `openapi.yaml` — evidência técnica da implementação
  atual e dos contratos vigentes. Representam o que foi implementado, não
  o que deve ser. Divergências entre código e requisitos documentados devem
  ser registradas (ver CLAUDE.md §3), não resolvidas automaticamente em
  favor do código.
- ECC (hooks, agents, skills) — camada auxiliar de guardrails, validações e
  automações. Reforça as regras do FieldOps; nunca as redefine.
- ECC Learning / Instincts — camada auxiliar de aprendizado. Padrões
  aprendidos não são normativos: não substituem requisito, regra de negócio,
  regra operacional, decisão arquitetural nem regra de workflow sem aprovação
  humana explícita.

Reason:
O perfil `standard` ativa guardrails alinhados com as regras do FieldOps
(`block-no-verify`, `doc-file-warning`, `config-protection`, `gateguard-fact-
force`) sem introduzir comportamentos incompatíveis com o workflow manual de
Git ou com o protocolo TDD exigido pelo CLAUDE.md. Perfil `strict` rejeitado:
adiciona hooks desnecessários no Windows e redundantes no workflow manual.
Perfil `minimal` rejeitado: não ativa proteção de `docs/` nem `gateguard`.

Alternatives considered:
Perfil `strict`, perfil `minimal`, configuração customizada hook-by-hook.

Impact:
Quando houver conflito entre ECC Learning / Instincts e as regras oficiais
do FieldOps (docs/, CLAUDE.md, project-state/, contratos técnicos), o
aprendizado deve ser tratado como não normativo e não deve ser aplicado
automaticamente. CL v1: `auto_approve=false` (aprovação manual
obrigatória antes de qualquer padrão se tornar ativo). CL v2: observer
desativado (`enabled: false`). Nenhum instinct existe para FieldOps (project
ID homunculus: 957db2ab6df0). ECC_HOOK_PROFILE não precisa ser definida
explicitamente: `hook-flags.js` resolve para `standard` por código quando a
variável não está no ambiente.

Status:
ACTIVE

---

### [2026-09-27] — MultipleBagFetchException em TemplateVersionRepository

Context:
`InspectionService.create()` chamava `findByIdWithSectionsAndItems` com JPQL
`LEFT JOIN FETCH tv.sections s LEFT JOIN FETCH s.items`. Hibernate 7.4.1
rejeita o fetch simultâneo de dois `List` (bags) → `MultipleBagFetchException`
→ 500 em todos os testes que criam inspeções. Bug pré-existente; não havia sido
detectado pois os IT tests também falhavam antes dessa sessão por outras razões.

Decision:
Remover `LEFT JOIN FETCH s.items` da query. Carregar `sections` via JOIN FETCH
(única bag). Adicionar `@BatchSize(size=50)` em `TemplateSection.items` para
que Hibernate carregue os itens em batch query separado quando acessados
(evita N+1 sem cartesian product).

Reason:
Mudança mínima que não altera tipos de coleção (`List` permanece), não requer
migração de dados, e resolve a exceção completamente. Para templates típicos
(≤ 20 sections × ≤ 30 items), o batch loading é inexpressivo em termos de
latência.

Alternatives considered:
- Mudar `List<TemplateSection>` para `Set<TemplateSection>` no `TemplateVersion`
  (fix canônico Hibernate): rejeitado por ser mais invasivo — requer atualização
  de todos os callers de `setSections()` em tests.
- `@Fetch(FetchMode.SUBSELECT)`: equivalente ao BatchSize mas menos explícito
  sobre o tamanho do lote.

Impact:
`TemplateSection.items` agora usa batch loading em vez de JOIN FETCH. Para
templates com muitas seções, Hibernate emite `CEIL(sections / 50)` queries
adicionais. Aceitável para o volume esperado no projeto.

Status:
ACTIVE

---

### [2026-09-26] — Comportamento do stop-format-typecheck no FieldOps (Windows)

Context:
O hook `stop-format-typecheck` (ativo no perfil `standard`) é o único mecanismo
ECC identificado que pode escrever em arquivos do projeto. Comportamento
auditado em detalhe no código-fonte do hook.

Decision:
Manter o hook ativo. Registrar as condições exatas de operação para que
sessões futuras não interpretem o comportamento atual como garantia permanente.

Condições verificadas no código:
- Extensões processadas: `.ts`, `.tsx`, `.js`, `.jsx` apenas.
- Extensões nunca afetadas: `.java`, `.yaml`, `.sql`, `.xml`, `.md`, `.json`,
  `.properties` e todos os arquivos do backend Java.
- `web/`: Prettier configurado (`.prettierrc` — printWidth: 100, singleQuote:
  true). Formatter ATIVO se condições de caminho permitirem.
- `mobile/`: nenhum formatter detectado → hook não executa em mobile.
- `backend/`: extensão `.java` excluída pelo filtro → hook nunca alcança Java.
- Condição de skip no Windows (comportamento do hook, não política de
  segurança permanente): `UNSAFE_PATH_CHARS = /[&|<>^%!\s()]/` (linha 33 de
  stop-format-typecheck.js). Se o caminho absoluto do arquivo contém espaços
  E o formatter usa binário `.cmd`, o batch inteiro é ignorado. No ambiente
  atual (`C:\Users\aluca\OneDrive\Área de Trabalho\fieldops-project`), os
  espaços em "Área de Trabalho" ativam este skip. Este é um efeito do caminho
  atual do projeto, não uma configuração de segurança projetada para o FieldOps.

Reason:
Documentar para continuidade de sessão e para que o comportamento não seja
interpretado erroneamente como política de segurança definitiva.

Alternatives considered:
Desativar via `ECC_DISABLED_HOOKS=stop:format-typecheck`: rejeitado — o hook
é inócuo no ambiente atual e a configuração Prettier de `web/` é consistente.

Impact:
LIMITAÇÃO: se o projeto for movido para um caminho sem espaços (ex.:
`C:\projects\fieldops`), o hook passará a formatar arquivos `.ts`/`.js` de
`web/` editados na sessão. A configuração Prettier está correta, mas o
comportamento deve ser compreendido. Se formatação automática não for desejada
nesse cenário futuro, usar `ECC_DISABLED_HOOKS=stop:format-typecheck` como
variável de ambiente local (sem versionar).

Status:
ACTIVE

---

### [2026-09-28] — RN-038/039: Path A — colunas booleanas em inspection_item_snapshots

Context:
`ItemSnapshot.rulesJson` existia como campo JSONB mas nunca era populado.
`TemplateItem` tem `observationRequiredOnFailure` e `evidenceRequiredOnFailure`
como colunas booleanas dedicadas. `createSnapshots()` não copiava esses campos.
Duas abordagens para implementar RN-038/039: Path A (migration V13 + colunas
booleanas) vs Path B (popular `rulesJson` com JSON e parsear em runtime).

Decision:
Path A — migração V13 + colunas booleanas explícitas em `inspection_item_snapshots`.

Reason:
Espelha o design de `template_items`. Evita parsing de JSON em `submit()`.
Indexável, tipado, simples de testar.

Impact:
V13 migration aplicada. `createSnapshots()` copia os valores de `TemplateItem`.
`submit()` valida respostas NON_CONFORMING via
`findByInspectionIdAndConformityFetchSnapshot` (JOIN FETCH para evitar N+1).

Status:
ACTIVE

---

### [2026-09-28] — RN-038/039: cross-module coupling inspection → evidence

Context:
ECC java-reviewer identificou que `InspectionExecutionService` importa
`EvidenceRepository` diretamente do módulo `evidence`.

Decision:
Aceitar o acoplamento direto — mesmo padrão de `NonConformityEvidenceValidator`.

Reason:
Projeto acadêmico. Anti-corruption layer adicionaria boilerplate sem benefício
prático. Coerência com padrão existente é preferível.

Status:
ACTIVE

---

### [2026-09-28] — rulesJson em ItemSnapshot intencionalmente não populado

Context:
`ItemSnapshot.rulesJson` existe na entidade e na tabela mas nunca é populado.
`TemplateItem` não tem campo `rulesJson` equivalente. As regras binárias foram
implementadas via colunas dedicadas (Path A, V13).

Decision:
`rulesJson` permanece null/unused — campo reservado para regras futuras mais complexas.

Reason:
Não há fonte correspondente em `TemplateItem` para copiar. Se necessário no
futuro, o campo está disponível sem nova migration.

Status:
ACTIVE

### [2026-11-01] — Shell autenticado como contêiner das telas administrativas

Context:
O painel tinha rotas lazy independentes, mas não possuía navegação comum, cabeçalho
com sessão, apresentação de notificações globais ou ponto consistente para
adaptar a navegação a telas estreitas.

Decision:
Agrupar as rotas administrativas sob um shell lazy autenticado. O shell filtra
os links pelo mapa de permissões existente, mostra sessão/perfil, executa o
logout já definido em AuthService e consome NotificationService. Rotas ainda sem
tela funcional ficam em placeholders compartilhados.

Reason:
Permite que implementações paralelas conectem suas telas à navegação sem
duplicar sessão, permissões ou layout. A navegação colapsa em telas estreitas, mantendo o conteúdo da rota no mesmo outlet.

Alternatives considered:
Adicionar navegação e cabeçalho em cada tela — rejeitado por duplicar comportamento
e dificultar consistência responsiva.

Impact:
Rotas /clients, /sites, /equipment, /users e /non-conformities estão registradas.
Os placeholders devem ser substituídos pelas telas funcionais conforme os
contratos de cada área; não simulam dados nem ações de negócio.

Status:
ACTIVE

---

### [2026-11-01] — Listagens administrativas reutilizam a tabela e os serviços de recursos

Context:
As listas de usuários, clientes, locais, equipamentos e não conformidades
precisam manter os padrões de paginação, ordenação, erros e estados vazios sem
duplicar componentes de tabela ou chamadas HTTP.

Decision:
Usar `DataTableComponent` nas cinco telas, com componentes específicos para
clientes e um componente de catálogo configurado pela rota para usuários, locais,
equipamentos e não conformidades. As buscas usam somente filtros descritos nos
contratos existentes. Clientes e locais relacionados são resolvidos por ID com
os serviços existentes quando exibidos nas listas.

Reason:
Preserva a API de recursos e os mocks já compartilhados; mantém uma única
implementação de paginação e estados de tabela sem nova dependência.

Impact:
As listas e seus filtros básicos estão conectados. Formulários e ações de
criação/edição/inativação permanecem em escopo separado, seguindo as telas e
confirmações descritas em `docs/telas-frontend.md`.

Status:
ACTIVE

---

### [2026-11-01] — Formulários de clientes e locais abrem como modais nas listas

Context:
`docs/telas-frontend.md` PEND-F01 deixa indefinido se FE-W04/06/09/12 devem ser
rotas próprias ou modais sobre as listas.

Decision:
FE-W06 (cliente) abre como modal em `/clients`; FE-W09 (local) abre como modal
em `/sites`. Os formulários de Usuário e Equipamento ainda não foram definidos.

Reason:
O cadastro e a edição são operações curtas e têm o mesmo conjunto de campos;
o modal mantém o contexto da lista e permite atualizar a paginação após salvar.

Impact:
As regras de FE-W06/09 seguem os DTOs atuais. O `clientId` do local é obrigatório
na criação e imutável na edição. PEND-F01 permanece parcialmente pendente para
FE-W04/12.

Status:
ACTIVE

---

### [2026-11-01] — Formulário de equipamento abre como modal na lista

Context:
FE-W12 não tinha rota definida no catálogo; FE-W12 precisa manter fixos o
`siteId` e o `qrCode` após a criação, conforme a normalização do contrato.

Decision:
FE-W12 abre como modal sobre `/equipment`. Na criação, exige local ativo, nome e
código QR; na edição, mostra local e QR como somente leitura.

Reason:
Mantém o padrão visual de FE-W06/09 e preserva o contexto dos equipamentos
enquanto oferece os campos permitidos pelo DTO de atualização.

Impact:
PEND-F01 permanece somente para o formulário de usuário (FE-W04). A busca QR
usa `GET /equipment/by-qr/{qrCode}`; conflitos de unicidade (RN-011) são
apresentados no próprio formulário.

Status:
ACTIVE

---

### [2026-11-01] — Formulário de usuário abre como modal e redefine senha via resposta da API

Context:
FE-W04 era a última tela afetada por PEND-F01. O contrato exige senha inicial
apenas na criação (mínimo de 8 caracteres); atualização não aceita senha. O
endpoint de redefinição retorna uma mensagem, mas a política de entrega não está
definida (PEND-01 do contrato-backend-frontend).

Decision:
FE-W04 abre como modal sobre `/users`. A lista confirma alterações de situação
e solicita redefinição antes de chamar a API. Após sucesso, a interface mostra
exatamente `ResetPasswordResponse.message`, sem alegar um método de entrega ou
exibir senha temporária.

Reason:
Mantém a lista como contexto e segue os campos e endpoints definidos sem
inventar um fluxo de senha não estabelecido nos requisitos.

Impact:
PEND-F01 resolvida para usuários, clientes, locais e equipamentos. PEND-01
continua em aberto para a política de redefinição e senha inicial.

Status:
ACTIVE

---

### [2026-11-01] — Tema administrativo segue a paleta do protótipo

Context:
As telas de referência usam superfícies carvão, textos claros e ações âmbar.
O shell e componentes Material existentes usavam superfícies claras e destaque
azul, reduzindo a fidelidade visual das cinco listas administrativas.

Decision:
Configurar o tema Angular Material em modo escuro com tons neutros carvão e
âmbar para ações primárias; aplicar as mesmas superfícies no shell e no fundo
da aplicação.

Reason:
Alinha as listas e modais com a paleta visível no protótipo, conservando os
componentes compartilhados e os pontos de quebra responsivos já existentes.

Impact:
O tema também se aplica às telas existentes do painel. Nenhuma lógica de
negócio, dependência ou contrato de API foi alterado.

Status:
ACTIVE

---

### [2026-11-01] — FE-W22 consulta a inspeção relacionada em modal enquanto FE-W20 está pendente

Context:
O protótipo liga cada não conformidade à inspeção, mas a rota FE-W20 não existe
no frontend. `docs/telas-frontend.md` requer que a lista permita consultar o
item relacionado. A API já oferece consulta da NC, da inspeção e das evidências.

Decision:
Na lista FE-W22, a ação “Ver inspeção relacionada” abre um modal somente leitura
que consulta os três recursos existentes, identifica o item do checklist e conta
as evidências associadas à NC. A lista usa o título da inspeção quando disponível
e mantém o UUID como fallback.

Reason:
Mantém a ação útil enquanto a rota FE-W20 não está implementada e evita navegar
para uma rota inexistente. Nenhuma edição, mudança de situação ou exclusão de NC
é exposta pela lista.

Impact:
FE-W22 cobre consulta dos detalhes relacionados; FE-W20 continua pendente para
planejamento, reatribuição, cancelamento e histórico da inspeção.

Status:
ACTIVE

---

### [2026-11-01] — Alinhamento do protótipo administrativo com dados reais do contrato

Context:
Revisão das telas FE-W03, FE-W05, FE-W08, FE-W11 e FE-W22 contra o protótipo
Lovable e os contratos atuais da API. A referência mostra colunas e ações que
não existem exatamente da mesma forma na tabela genérica atual.

Decision:
- Nome/e-mail de usuário e contato de local usam campo secundário na mesma célula.
- A coluna "Último acesso" mostra `—`, pois o modelo `User` e a API não expõem
  esse dado; `createdAt` não será usado como aproximação.
- Contagens de locais/equipamentos vêm das rotas aninhadas paginadas existentes;
  respostas atrasadas de páginas antigas não substituem as contagens atuais.
- QR Code é codificado localmente a partir de `Equipment.qrCode`; nenhuma
  informação do ativo é enviada a um gerador externo. O histórico usa a consulta
  somente leitura `GET /inspections?equipmentId=...`.
- FE-W22 filtra também por `inspectionId`, parâmetro já implementado pela API,
  e conta evidências pelo vínculo `nonConformityId`.
- As cinco telas exibem ações nomeadas na linha; as demais telas continuam com
  o menu padrão da `DataTableComponent`.

Reason:
Reproduz a hierarquia visual do protótipo com os dados efetivamente disponíveis,
sem afirmar um último acesso inexistente, alterar estados de NC ou criar rotas
de detalhe que ainda não existem.

Impact:
`web/package.json` e `web/package-lock.json` incluem `qr@0.7.2`, uma biblioteca
sem dependências de produção para gerar SVG. O `npm audit` antes/depois de sua
adição reportou 34 vulnerabilidades (21 moderadas, 10 altas e 3 críticas); o
pacote `qr` não aparece entre os pacotes vulneráveis. Nenhuma correção automática
de dependências foi executada; atualizar o conjunto é tarefa separada.

Status:
ACTIVE

---

### [2026-11-01] — Ações de situação preservadas quando o protótipo as omite

Context:
O protótipo simplifica ações de ativação/inativação em algumas linhas, enquanto
`docs/telas-frontend.md` exige essas operações para usuários, clientes, locais e
equipamentos. RN-008 e RN-013 também exigem bloqueio/inativação sem exclusão dos
registros usados em inspeções.

Decision:
Manter as ações documentadas de situação, com visibilidade por perfil e diálogo
de confirmação. A lista de NC continua somente leitura, conforme RN-056/057.

Reason:
As regras documentadas definem o comportamento de negócio; o protótipo orienta
a composição visual, mas não substitui os fluxos normativos.

Impact:
As operações de situação permanecem acessíveis na interface em linha, com
mensagens que explicam preservação do histórico. Não são adicionadas ações de
edição ou exclusão de NC.

Status:
ACTIVE

---
