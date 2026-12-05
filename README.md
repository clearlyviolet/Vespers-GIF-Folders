# Vesper's GIF Folders

[English](#english) · [Português (Brasil)](#português-brasil)

A Discord media-folder plugin with ready-to-install Windows x64 editions for **Equicord**, **Vencord**, and **Kittycord**. The Kittycord edition integrates Vesper directly into Kittycord's first-party plugin manager.

---

## English

### Download

**All packages:** [Open GitHub Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

| Client | Package | Installation guide |
| --- | --- | --- |
| **Kittycord** | [Native Kittycord Windows x64 release](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases/tag/kittycord-v0.1.1) | [Kittycord guide](docs/INSTALL-KITTYCORD-EN.md) |
| **Vencord** | Windows x64 package in [Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases) | [Vencord guide](platforms/vencord/README.md) |
| **Equicord** | Vesper Edition Windows x64 package in [Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases) | [Equicord guide](docs/INSTALL-EN.md) |

The **native Kittycord edition** is the recommended option for current Kittycord desktop builds. It registers Vesper as a first-party Kittycord plugin and uses Kittycord's native plugin manager, settings, DataStore, chat-bar API, modals, and context menus. The older custom-plugin port remains documented for legacy installations.

**These packages are not standalone Discord installers.** They patch an existing Discord Desktop installation. They do not include Discord itself.

### Kittycord Native Edition

The Kittycord Windows x64 release includes the standalone Kittycord desktop payload with Vesper's GIF Folders integrated, install/uninstall scripts, build information, source references, license notices, and SHA-256 checksums.

Quick installation:
1. Download the [Vesper Kittycord Windows x64 ZIP](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases/tag/kittycord-v0.1.1).
2. Extract the complete ZIP to a temporary folder.
3. Close Discord, Discord PTB, and Discord Canary completely.
4. Run `Install-VesperKittycord.bat` and select the installation to patch.
5. Start Discord, open **Settings → Plugins**, and enable `VesperGifFoldersKittycord`. Kittycord enables its required `ChatInputButtonAPI` dependency automatically.
6. Press **Alt+G** to open Vesper's GIF Folders.

The compiled client payload is stored in `%LOCALAPPDATA%\\VesperKittycord`. Keep that folder while the custom build is installed. The updater built into Kittycord is disabled in this distribution to prevent it from replacing the Vesper build with a different client package. Install future updates manually using the next Vesper Kittycord release.

See the [full Kittycord installation, update, and uninstall guide](docs/INSTALL-KITTYCORD-EN.md).

**Kittycord requirements:** Windows 10 or 11, 64-bit, and a regular Discord Desktop installation under `%LOCALAPPDATA%`. Microsoft Store/sandboxed Discord installations, macOS, Linux, and Discord Web are not supported by this native package.

### Plugin features

Feature availability can vary slightly by client integration.

- Create multiple folders for saved media.
- Save GIFs, images, and supported video files from Discord context menus.
- Import Discord's native GIF favorites.
- Rename, search, reorder, move, and bulk-select saved items.
- Cache media locally so saved items can continue working when source links expire or become unavailable.
- Create a portable full-library JSON backup and restore it in another compatible Vesper installation.
- Export media files with folder names preserved, then import the exported folder structure or individual supported files.
- Send several GIFs in succession without closing the manager.
- Open or close the manager with a keyboard shortcut (Alt+G by default).
- Adjust grid layout, preview behavior, and interface options.
- Find duplicate entries using URL, exact-file, and visual-frame comparisons where the runtime supports image decoding.
- Search GIPHY for trending or keyword-based GIFs, preview results, and send them directly to chat. Each official client includes its own GIPHY application key, so no setup is required. Search results are not added to the Vesper library.

See the [GIPHY Search setup and usage guide](docs/GIPHY-SEARCH.md). Users can optionally override the bundled key in plugin settings.

**Backup and restore:** `Backup JSON` creates one portable `.giffolders.json` file for the whole library. Embedded media restoration is limited to 20 MB per item; larger or unavailable items depend on their original links. `Export files` writes regular media files while preserving folder names; use `Import exported folder` to restore that structure. The JSON backup importer accepts files up to 200 MB.

### Compatibility

| Target | Status |
| --- | --- |
| Equicord Desktop, Windows x64 | Vesper Edition build target |
| Equicord development build | Plugin source built and tested locally |
| Vencord Desktop, Windows x64 | Ready-to-install Vesper package; source build available |
| Kittycord Desktop, Windows x64 | Native first-party plugin build; local signed-in client validated |
| Discord Web / browser | Not supported for native file operations |
| macOS / Linux | No ready-to-install native package provided |

The Kittycord native plugin is located at `platforms/kittycord/native/vesperGifFolders`. The legacy `.plugin.js` port is retained for older Kittycord installations. **Do not load the legacy custom plugin at the same time as the native Kittycord edition:** both implementations use the same Vesper library and cache keys.

### Source builds and releases

- [Equicord workflow](.github/workflows/build-vesper-edition.yml) builds the Equicord Windows package.
- [Vencord workflow](.github/workflows/build-vencord.yml) builds the Vencord Windows x64 package.
- [Kittycord workflow](.github/workflows/build-kittycord.yml) builds the native Kittycord Windows x64 package.

Release tag conventions:
- `edition-vX.Y.Z` builds and publishes the Equicord Vesper Edition.
- `vencord-vX.Y.Z` builds and publishes the Vencord package.
- `kittycord-vX.Y.Z` builds and publishes the native Kittycord package.

Running a workflow manually creates a downloadable Actions artifact for testing without publishing a release. Each packaged build records its exact client and plugin source commits in `BUILD-INFO.txt` and includes SHA-256 checksums.

### Privacy and trust

Folder metadata, plugin settings, and media cache are stored locally using the client's storage facilities. The plugin does not provide a hosted account, cloud-sync service, or remote analytics endpoint. GIPHY Search calls GIPHY directly from the client using the platform-specific bundled application key; this key is public to client inspectors and is not a server secret. See [PRIVACY.md](docs/PRIVACY.md) and the [GIPHY Search guide](docs/GIPHY-SEARCH.md). JSON backups can contain folder names, saved media links, and embedded media bytes; exported folders contain the media files saved by the user. Store and share these files carefully.

Review the installation scripts, source references, third-party notices, licenses, and checksums before running a package. Equicord, Vencord, Kittycord, and Discord are separate projects; this repository is an unofficial community distribution and is not affiliated with or endorsed by Discord Inc.

**Terms of Service notice:** modifying the Discord client is contrary to Discord's Terms of Service. Use these client modifications at your own discretion.

### Credits and license

This project is derived from the Vencord-style GIF Folders work originally published by **Thunde**. Existing copyright and license notices in the source files are retained. New changes and maintenance should be credited separately from the original work.

The plugin is licensed under **GNU GPL version 3 or later**. See [LICENSE](LICENSE).

---

## Português (Brasil)

### Downloads

**Todos os pacotes:** [Abrir a página de Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

| Cliente | Pacote | Guia de instalação |
| --- | --- | --- |
| **Kittycord** | [Release nativa Kittycord para Windows x64](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases/tag/kittycord-v0.1.1) | [Guia Kittycord](docs/INSTALL-KITTYCORD-PT-BR.md) |
| **Vencord** | Pacote Windows x64 na página de [Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases) | [Guia Vencord](platforms/vencord/README-PT-BR.md) |
| **Equicord** | Pacote Vesper Edition Windows x64 na página de [Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases) | [Guia Equicord](docs/INSTALL-PT-BR.md) |

A **edição nativa para Kittycord** é a opção recomendada para as versões atuais do Kittycord Desktop. Ela integra o Vesper ao gerenciador oficial de plugins do Kittycord, utilizando o PluginManager, as configurações, o DataStore, a API da barra de mensagens, os modais e os menus de contexto nativos. O antigo port de plugin personalizado continua documentado para instalações legadas.

**Estes pacotes não são instaladores independentes do Discord.** Eles modificam uma instalação existente do Discord Desktop. O próprio Discord não está incluído.

### Kittycord Native Edition

A release Kittycord para Windows x64 inclui o cliente Kittycord compilado com o Vesper's GIF Folders integrado, scripts de instalação e desinstalação, informações da compilação, referências ao código-fonte, avisos de licenças e hashes SHA-256.

Instalação rápida:
1. Baixe o [ZIP Vesper Kittycord para Windows x64](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases/tag/kittycord-v0.1.1).
2. Extraia o ZIP completo para uma pasta temporária.
3. Feche completamente o Discord, Discord PTB e Discord Canary.
4. Execute `Install-VesperKittycord.bat` e selecione a instalação que deseja modificar.
5. Abra o Discord, entre em **Configurações → Plugins** e habilite `VesperGifFoldersKittycord`. O Kittycord habilita automaticamente a dependência obrigatória `ChatInputButtonAPI`.
6. Pressione **Alt+G** para abrir o gerenciador do Vesper.

O cliente compilado fica em `%LOCALAPPDATA%\\VesperKittycord`. Mantenha essa pasta enquanto a versão personalizada estiver instalada. O atualizador interno do Kittycord fica desativado nesta distribuição para impedir que substitua a compilação Vesper por outro pacote de cliente. As atualizações devem ser instaladas manualmente, usando a próxima release Vesper Kittycord.

Consulte o [guia completo de instalação, atualização e desinstalação do Kittycord](docs/INSTALL-KITTYCORD-PT-BR.md).

**Requisitos do Kittycord:** Windows 10 ou 11, 64 bits, e uma instalação tradicional do Discord Desktop em `%LOCALAPPDATA%`. A versão da Microsoft Store/instalações isoladas, macOS, Linux e Discord Web não são compatíveis com este pacote nativo.

### Funcionalidades do plugin

A disponibilidade de algumas funções pode variar conforme a integração de cada cliente.

- Crie várias pastas para organizar suas mídias salvas.
- Salve GIFs, imagens e vídeos compatíveis pelo menu de contexto do Discord.
- Importe os GIFs favoritos nativos do Discord.
- Renomeie, pesquise, reordene, mova e selecione vários itens de uma só vez.
- Armazene mídias em cache local para que os itens salvos continuem funcionando mesmo quando os links originais expirarem ou ficarem indisponíveis.
- Crie um backup JSON portátil de toda a biblioteca e restaure-o em outra instalação compatível do Vesper.
- Exporte arquivos de mídia preservando os nomes das pastas e importe a estrutura exportada ou arquivos individuais compatíveis.
- Envie vários GIFs em sequência sem precisar fechar o gerenciador.
- Abra ou feche o gerenciador com um atalho de teclado (Alt+G por padrão).
- Ajuste a grade, o comportamento das prévias e outras opções da interface.
- Encontre itens duplicados por URL, comparação exata de arquivos e comparação visual de quadros, quando o ambiente oferecer suporte à decodificação de imagens.
- Pesquise GIFs em alta ou por palavras-chave no GIPHY, visualize prévias e envie os resultados diretamente ao chat. Cada cliente oficial inclui sua própria chave de aplicação GIPHY, sem exigir configuração. Os resultados da pesquisa não são adicionados à biblioteca do Vesper.

Consulte o [guia de configuração e uso da pesquisa GIPHY](docs/GIPHY-SEARCH.md). A chave integrada pode ser substituída opcionalmente nas configurações do plugin.

**Backup e restauração:** `Backup JSON` cria um único arquivo `.giffolders.json` portátil com a biblioteca inteira. A restauração de mídias incorporadas é limitada a 20 MB por arquivo; itens maiores ou indisponíveis dependem dos links originais. `Export files` salva as mídias como arquivos comuns, preservando os nomes das pastas; use `Importar pasta exportada` para restaurar essa estrutura. O importador de backup JSON aceita arquivos de até 200 MB.

### Compatibilidade

| Alvo | Status |
| --- | --- |
| Equicord Desktop, Windows x64 | Plataforma-alvo da Vesper Edition |
| Equicord em compilação de desenvolvimento | Código do plugin compilado e testado localmente |
| Vencord Desktop, Windows x64 | Pacote Vesper pronto para instalar; código-fonte disponível |
| Kittycord Desktop, Windows x64 | Plugin nativo integrado; cliente real com sessão iniciada validado localmente |
| Discord Web / navegador | Sem suporte para operações nativas de arquivos |
| macOS / Linux | Não há pacote nativo pronto para instalar |

O plugin nativo do Kittycord fica em `platforms/kittycord/native/vesperGifFolders`. O port legado `.plugin.js` continua disponível para instalações antigas do Kittycord. **Não carregue o plugin personalizado antigo ao mesmo tempo que a edição nativa:** as duas implementações utilizam as mesmas chaves da biblioteca e do cache do Vesper.

### Código-fonte e releases

- O [workflow Equicord](.github/workflows/build-vesper-edition.yml) compila o pacote Vesper Edition para Windows.
- O [workflow Vencord](.github/workflows/build-vencord.yml) compila o pacote Vencord para Windows x64.
- O [workflow Kittycord](.github/workflows/build-kittycord.yml) compila o pacote nativo Kittycord para Windows x64.

Padrões das tags de release:
- `edition-vX.Y.Z` compila e publica a Vesper Edition para Equicord.
- `vencord-vX.Y.Z` compila e publica o pacote Vencord.
- `kittycord-vX.Y.Z` compila e publica o pacote nativo Kittycord.

Executar um workflow manualmente gera um artefato baixável na página Actions para testes, sem publicar uma release. Cada pacote registra os commits exatos do cliente e do plugin em `BUILD-INFO.txt` e inclui hashes SHA-256.

### Privacidade e confiança

Os metadados das pastas, as configurações do plugin e o cache de mídia são armazenados localmente, usando os recursos do próprio cliente. O plugin não oferece conta hospedada, sincronização em nuvem ou endpoint de análise remota. A pesquisa GIPHY acessa o serviço diretamente pelo cliente usando a chave de aplicação integrada de cada plataforma; essa chave é pública para quem inspecionar o cliente e não é um segredo de servidor. Consulte [PRIVACY.md](docs/PRIVACY.md) e o [guia da pesquisa GIPHY](docs/GIPHY-SEARCH.md). Os backups JSON podem conter nomes de pastas, links de mídias salvas e dados de mídia incorporados; as pastas exportadas contêm os arquivos de mídia salvos pelo usuário. Armazene e compartilhe esses arquivos com cuidado.

Confira os scripts de instalação, as referências ao código-fonte, os avisos de terceiros, as licenças e os hashes antes de executar qualquer pacote. Equicord, Vencord, Kittycord e Discord são projetos distintos; este repositório é uma distribuição comunitária não oficial, sem afiliação ou endosso da Discord Inc.

**Aviso sobre os Termos de Serviço:** modificar o cliente Discord contraria os Termos de Serviço da plataforma. O uso dessas modificações fica a seu critério.

### Créditos e licença

Este projeto é derivado do trabalho de GIF Folders no estilo Vencord originalmente publicado por **Thunde**. Os avisos de direitos autorais e as notificações de licença existentes nos arquivos-fonte foram mantidos. Novas alterações e manutenção devem receber créditos próprios, separados dos créditos do trabalho original.

O plugin é licenciado sob a **GNU GPL versão 3 ou posterior**. Consulte [LICENSE](LICENSE).
