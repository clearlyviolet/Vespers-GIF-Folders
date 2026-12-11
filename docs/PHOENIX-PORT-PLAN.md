# Equicord Phoenix port

## Status

**Research / compatibility spike. Not yet a working Phoenix plugin.**

This branch tracks a separate Phoenix integration while preserving the existing Equicord Legacy, Vencord, and Kittycord editions.

As of 2026-12-11, Equicord's public Phoenix status update says the project is still finishing settings tabs, testing the updater, porting more plugins, and building its plugin APIs. The public announcement does not publish a stable third-party plugin SDK or a complete API contract yet. The Phoenix rewrite is not a drop-in runtime for the current React/Electron plugin.

Upstream status:
- https://equicord.org/news/phoenix-status-update
- https://equicord.org/news/phoenix-progress
- https://github.com/Equicord/Equicord

## Compatibility principles

1. Keep the current plugin implementations and release workflows unchanged.
2. Treat Phoenix as a separate host target, not as another build flag on the legacy plugin.
3. Preserve the Vesper library data format and migration compatibility.
4. Keep host-specific UI, storage, context-menu, chat composer, modal, and lifecycle calls behind a Phoenix adapter.
5. Do not claim compatibility or publish installable packages until the plugin can be built against a public, pinned Phoenix/Equicord SDK and exercised in a real Phoenix client.

## Existing Vesper functionality to preserve

- Folder creation, rename, reorder, search, and deletion.
- Save media from message/image/video context menus.
- Import Discord GIF favorites.
- Move and bulk-delete saved entries.
- Local media cache and legacy cache migration.
- Portable JSON backup/restore and file export/import.
- Duplicate detection.
- GIPHY search, previews, pagination, and sending to chat.
- Keyboard shortcut, chat-bar entry point, settings, and PT-BR/EN translations.

## Porting work plan

### Phase 0 - Baseline and API discovery
- Pin the current Vesper source revision and record its data schema.
- Obtain the public Phoenix/Equicord source revision and plugin API documentation when released.
- Identify supported extension/plugin loading, lifecycle, storage, network, media, context-menu, composer, modal, settings, and localization APIs.
- Build a minimal no-op plugin against the real SDK before moving application code.

### Phase 1 - Separate reusable logic

Progress: **in progress**. The first host-independent module is committed at `platforms/equicord-phoenix/core/library.ts`.

- [x] Extract portable library types and backup/entry parsing helpers.
- [x] Preserve legacy `originalSrc` / `src` backup compatibility and the existing duplicate matching rules.
- [x] Extract immutable folder creation, rename, delete, ordering, entry moves, bulk moves, and entry reordering.
- [x] Extract URL hashing, legacy hash indexing, cache budget parsing, metadata validation, and pure LRU eviction planning.
- [x] Extract GIPHY response parsing, pagination normalization, canonical share URL validation, and analytics URL validation.
- [x] Document backup, folder-operation, cache, and GIPHY regression cases in `platforms/equicord-phoenix/core/README.md`.
- [x] Add a committed automated regression suite; all 13 tests pass locally.\n- [x] Run strict TypeScript checks for the extracted core and test suite.
- [x] Extract pure legacy cache migration decisions: data-URL header parsing, metadata normalization, migration metadata construction, collision-safe source resolution, legacy index reconciliation, orphan-record cleanup planning, and the legacy-deletion safety gate.
- [x] Extract stable storage identifiers and pure current/v2/v1/default library-source precedence into `core/persistence.ts`; preserve existing key names and migration order.\n- [ ] Keep binary decoding, Blob creation, storage transactions, concurrency, and migration scheduling in the eventual Phoenix host adapter.
- [ ] Keep platform adapters responsible for persistence and UI integration.

The portable core now has 77 passing automated tests, and both the core and test suite pass strict TypeScript checks in the local Equicord development workspace. Portable storage and migration services now have in-memory regression coverage; actual Phoenix API integration and real-client storage QA remain blocked until the host API is verifiable.\n\n### Phase 2 - Phoenix adapter and UI
- Implement Phoenix lifecycle and settings integration.
- Implement local persistence and media-cache access using supported APIs only.
- Rebuild the manager UI using the Phoenix-supported UI framework.
- Port context-menu actions, composer integration, modal behavior, and the Alt+G shortcut only where the SDK exposes supported hooks.

### Phase 3 - QA
- Compile against a pinned Phoenix SDK/client revision.
- Verify startup/shutdown cleanup and error recovery.
- Test existing JSON backups and cache migration against a copy of real Vesper data.
- Test save, send, import/export, bulk actions, duplicates, GIPHY, language, and settings.
- Publish a QA artifact only after a real client smoke test.

## Current blocker

The Phoenix plugin API is not yet documented publicly as a stable third-party contract. The legacy implementation depends on React components, Webpack module discovery, Electron/Node helpers, and Vencord-style plugin APIs. Reusing those calls in Phoenix without confirmed equivalents would create a nonfunctional or unsafe port.

**Next required input from upstream:** a public Phoenix/Equicord source repository or development SDK revision containing the plugin trait/API, example plugins, storage facilities, and UI integration contracts. Once available, implement against that exact revision and pin it in the build workflow.

---

# Port do Equicord Phoenix

## Status

**Pesquisa e preparação de compatibilidade. Ainda não é um plugin funcional para Phoenix.**

Esta branch acompanha uma integração separada para Phoenix e mantém intactas as edições existentes para Equicord Legacy, Vencord e Kittycord.

Em 11/12/2026, a atualização pública do Equicord informa que o projeto Phoenix ainda está finalizando abas de configurações, testando o atualizador, portando mais plugins e desenvolvendo suas APIs de plugins. O anúncio público ainda não fornece um SDK estável para plugins de terceiros nem um contrato completo das APIs. A reescrita Phoenix não é um ambiente compatível diretamente com o plugin atual baseado em React/Electron.

Fontes oficiais:
- https://equicord.org/news/phoenix-status-update
- https://equicord.org/news/phoenix-progress
- https://github.com/Equicord/Equicord

## Princípios de compatibilidade

1. Manter inalteradas as implementações e workflows atuais.
2. Tratar Phoenix como um alvo independente, não como uma simples opção de compilação do plugin legado.
3. Preservar o formato dos dados da biblioteca Vesper e a compatibilidade de migração.
4. Isolar interface, armazenamento, menus de contexto, barra de mensagens, modais e ciclo de vida em um adaptador Phoenix.
5. Não declarar compatibilidade nem publicar pacotes instaláveis antes de compilar contra um SDK público e fixado e testar em um cliente Phoenix real.

## Funcionalidades que precisam ser preservadas

- Criar, renomear, reordenar, pesquisar e excluir pastas.
- Salvar mídias pelos menus de contexto de mensagens, imagens e vídeos.
- Importar os GIFs favoritos do Discord.
- Mover e excluir vários itens.
- Cache local de mídia e migração de cache legado.
- Backup/restauração JSON e exportação/importação de arquivos.
- Detecção de duplicatas.
- Pesquisa GIPHY, prévias, paginação e envio ao chat.
- Atalho de teclado, botão na barra de mensagens, configurações e traduções PT-BR/EN.

## Plano de portabilidade

### Fase 0 - Base e descoberta das APIs
- Fixar a revisão atual do Vesper e documentar o esquema dos dados.
- Obter o código-fonte público do Phoenix/Equicord e a documentação das APIs quando forem disponibilizados.
- Identificar APIs de carregamento de plugins, ciclo de vida, armazenamento, rede, mídia, menus de contexto, compositor de mensagens, modais, configurações e localização.
- Compilar um plugin mínimo sem funcionalidades usando o SDK real antes de migrar a lógica.

### Fase 1 - Separação da lógica reutilizável
- [x] Extrair modelos de dados, operações de pastas, validação de importação/exportação, comparação de duplicatas e tratamento das respostas GIPHY do código específico de React/Discord.
- [x] Criar 77 testes automatizados para compatibilidade dos backups, pastas, cache, GIPHY, migração e persistência; todos passam.
- [x] Verificar o núcleo e a suíte de testes com TypeScript em modo estrito.
- [x] Centralizar as chaves de armazenamento existentes e preservar a prioridade de migração atual/v2/v1/padrão.
- [x] Extrair a construção do backup JSON v2 sem dependências de host.
- [x] Extrair o planejamento puro de importação por pasta, sem alterar a biblioteca original.
- [x] Extrair a construção pura do formato JSON de backup v2, incluindo entradas, envelope, mídia incorporada opcional e nomes de pasta especiais.
- [x] Extrair o planejamento de importação por pasta, preservando URLs legadas, IDs novos, data de importação e deduplicação sem mutar a biblioteca.
- [x] Extrair planejamento de reconciliacao do indice do cache legado, incluindo pares de metadados/dados, hashes ambiguos e limpeza segura de registros orfaos.
- [x] Extrair inspecao do tamanho Base64 antes da decodificacao e planejamento do cache legado monolitico, com resolucao de hashes antigos sem ambiguidades.
- [x] Extrair executor neutro da migracao de cache, com gravacao verificada, remocao protegida, processamento sequencial e recuperacao segura de falhas.
- [ ] Manter os adaptadores de plataforma responsáveis pela persistência e integração da interface.

O núcleo portátil agora tem 38 testes automatizados aprovados. A integração real com armazenamento, migração binária e Phoenix continua pendente até que as APIs do host possam ser verificadas.

- [x] Extrair um leitor incremental de valores JSON para backups grandes, com suporte a UTF-8 fragmentado e estruturas aninhadas.
- [x] Extrair um parser incremental do envelope de backup, entregando cada entrada ao adaptador sem carregar a biblioteca inteira na memória.
- [x] Integrar o parser ao planejador de importação incremental, mantendo deduplicação por pasta e expondo resultados parciais em caso de backup truncado.
- [x] Extrair a geração incremental do JSON de backup v2, preservando a ordem e delegando a incorporação de mídia ao adaptador.

### Fase 2 - Adaptador e interface Phoenix
- Implementar integração com o ciclo de vida e as configurações do Phoenix.
- Implementar persistência local e acesso ao cache usando apenas APIs suportadas.
- Reconstruir o gerenciador usando o framework de interface suportado pelo Phoenix.
- Portar ações dos menus de contexto, integração com o compositor, modais e atalho Alt+G somente quando o SDK oferecer os pontos de extensão correspondentes.

### Fase 3 - QA
- Compilar contra uma revisão fixada do SDK/cliente Phoenix.
- Verificar inicialização, encerramento, limpeza de recursos e recuperação de erros.
- Testar backups JSON existentes e migração de cache usando uma cópia dos dados reais do Vesper.
- Testar salvamento, envio, importação/exportação, ações em lote, duplicatas, GIPHY, idioma e configurações.
- Publicar um artefato de QA somente após um teste real no cliente.

## Bloqueio atual

A API de plugins do Phoenix ainda não foi publicada como um contrato estável e documentado para terceiros. A implementação legada depende de componentes React, descoberta de módulos via Webpack, recursos Electron/Node e APIs de plugins no estilo Vencord. Reutilizar essas chamadas no Phoenix sem equivalentes confirmados produziria um port não funcional ou inseguro.

**Próximo requisito do upstream:** um repositório público do Phoenix/Equicord ou uma revisão do SDK de desenvolvimento contendo o trait/API de plugins, plugins de exemplo, recursos de armazenamento e contratos de integração de interface. Assim que estiver disponível, a implementação deve usar essa revisão exata e fixá-la no workflow de compilação.

### Phase 1 addition: legacy cache storage bridge
- [x] Connect the sequential migration runner to the Vesper-owned key/value and media-store contracts.
- [x] Read legacy v1 metadata/blob pairs and older data-URL records; require host-supplied decoding.
- [x] Verify new media byte-for-byte before removing legacy keys; retain old records on read, write, or verification failure.
- [x] Reject oversized legacy data URLs before allocating decoded bytes and avoid overwriting a current cache write that races migration.
- [ ] Bind these Vesper-owned ports to verified Phoenix storage APIs and test migration against a copy of real user data.

### Phase 1 addition: portable persistence services
- [x] Add a storage-backed library service preserving current/v2/v1 migration precedence, legacy URL normalization, folder order, and special folder names.
- [x] Verify folder/order saves and roll back partial writes.
- [x] Add a media-cache service for on-demand reads, verified writes, replacement rollback, LRU updates, byte-budget eviction, and pinned media.
- [x] Cover the services with in-memory adapter tests and strict TypeScript checks.
- [ ] Bind these services to the actual Phoenix storage/network APIs and test with a real Phoenix client and a copy of real user data.

### Phase 1 addition: runtime and service orchestration
- [x] Compose library, media cache, backup, GIPHY, and settings services behind a Vesper-owned runtime coordinator.
- [x] Register and release the Alt+G shortcut through the host contract; clean up settings subscriptions and UI lifecycle on stop.
- [x] Discover and migrate legacy cache formats only after the saved library has loaded.
- [x] Reach 75 passing portable regression tests with strict TypeScript checks.
- [ ] Implement the concrete Equicord Phoenix host adapter from a published SDK and verify the plugin inside a real Discord client.

### Phase 1 addition: manager and message workflows
- [x] Provide a subscribable manager controller with typed actions for folder management, local search, selection, bulk move/delete, sending, and caching.
- [x] Define Vesper-owned host contracts for message context-menu registration, a chat-bar button, and optional native-favorites reading.
- [x] Wire runtime startup/shutdown to register and release those host hooks, and preserve partial native-favorites imports.
- [ ] Implement these contracts against published Phoenix UI, message-menu, and Discord-favorites APIs when the upstream SDK exposes them.
