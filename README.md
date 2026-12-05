# Vesper's GIF Folders

[English](#english) · [Português (Brasil)](#português-brasil)

A Discord media-folder plugin with ready-to-install Windows x64 distributions for **Equicord**, **Vencord**, and **Kittycord**, plus a legacy custom plugin port for Kittycord.

---

## English

### Download Vesper Edition

**Windows x64 package:** [Open GitHub Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

The release ZIP contains:
- The Equicord desktop patch payload, compiled with Vesper's GIF Folders included.
- The official Equilotl command-line installer from the Equicord project.
- Install and uninstall scripts.
- Build information, third-party notices, licenses, and SHA-256 checksums.

**This is not a standalone Discord installer.** It patches an existing Discord Desktop installation using Equilotl. The package does not include Discord itself and does not create an installer executable of its own.

Quick installation:
1. Download the latest Windows x64 ZIP from Releases.
2. Extract it to any temporary folder.
3. Run `Install-VesperEdition.bat` and select the Discord installation in Equilotl.
4. The package is copied to `%LOCALAPPDATA%\VesperEdition` before patching. Keep that folder in place: the injected loader references the build files there.
5. To remove the modification, run `Uninstall-VesperEdition.bat` from the installed package folder.

See [the full Windows installation guide](docs/INSTALL-EN.md).

For a ready-to-install **Vencord Windows x64 package**, open the [Vencord releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases). For source builds and other platforms, see the [Vencord port and installation guide](platforms/vencord/README.md). Kittycord users can install the [native Kittycord Windows x64 edition](docs/INSTALL-KITTYCORD-EN.md); the legacy custom-plugin port is also documented in [the Kittycord platform guide](platforms/kittycord/README.md).

### Plugin features

Feature availability varies by client. The native Kittycord edition integrates Vesper's GIF Folders into Kittycord's first-party plugin manager. A legacy custom-plugin port is retained for older installations.

- Create multiple folders for saved media.
- Save GIFs, images, and supported video files from Discord context menus.
- Import Discord's native GIF favorites.
- Rename, search, reorder, move, and bulk-select saved items.
- Cache media locally so saved items can continue working when source links expire or become unavailable.
- Create a portable full-library JSON backup and restore it in another Vesper Edition installation.
- Export media files with folder names preserved, then import the exported folder structure or individual supported files.
- Send several GIFs in succession without closing the manager.
- Keyboard shortcut to open or close the manager (Alt+G by default).
- Adjustable grid layout, preview behavior, and interface options.
- Find duplicate entries using URL, exact-file, and visual-frame comparisons where the runtime supports image decoding.
- Search GIPHY for trending or keyword-based GIFs, preview results, and send them directly to chat. Search results are not added to the Vesper library.

See the [GIPHY Search setup and usage guide](docs/GIPHY-SEARCH.md).

**Backup and restore:** `Backup JSON` creates one portable `.giffolders.json` file for the whole library. The importer restores embedded media up to the 20 MB per-file limit; larger or unavailable items depend on their original links. `Export files` writes media as regular files while preserving folders; use `Import exported folder` to restore that folder structure.

### Compatibility

| Target | Status |
| --- | --- |
| Equicord Desktop, Windows x64 | Vesper Edition build target |
| Equicord development build | Plugin source has been built and tested locally |
| Vencord Desktop, Windows x64 | Prebuilt Vesper Vencord package; source build also available |
| Kittycord Desktop, Windows x64 | Native Kittycord Edition build target; first-party plugin build and local signed-in client validated |
| Discord Web / browser | Not supported for native file operations |

The plugin lives in `src/userplugins/gifFolders` when building Equicord from source. The custom plugin build process is documented in [Equicord official guide](https://docs.equicord.org/installing/custom-plugin/). The native Kittycord edition is built by the separate [Kittycord workflow](.github/workflows/build-kittycord.yml); the legacy custom-plugin port is documented in [the Kittycord platform guide](platforms/kittycord/README.md).

### Source build and releases

The Equicord Windows package is built by [GitHub Actions](.github/workflows/build-vesper-edition.yml). A separate [Vencord workflow](.github/workflows/build-vencord.yml) builds the Vencord port and packages it with the official Vencord CLI for Windows x64. A third workflow, [build-kittycord.yml](.github/workflows/build-kittycord.yml), creates the native Kittycord Windows x64 distribution.

- Push a tag named `edition-vX.Y.Z` to build and publish a GitHub Release.
- Push a tag named `vencord-vX.Y.Z` to build and publish the Vencord Windows x64 package.
- Push a tag `kittycord-vX.Y.Z` to build and publish the native Kittycord Windows x64 package.
- Run any of the three workflows manually to create a downloadable Actions artifact for testing.
- Each package records its exact client and plugin source commits in `BUILD-INFO.txt`.

See the [Equicord installation guides](docs/INSTALL-PT-BR.md) and the separate [Kittycord native guide in Portuguese](docs/INSTALL-KITTYCORD-PT-BR.md) or [English](docs/INSTALL-KITTYCORD-EN.md).

### Privacy and trust

The plugin stores its folder metadata and media cache locally through the client storage facilities. It does not provide a hosted account or cloud-sync service. See [PRIVACY.md](docs/PRIVACY.md).

The Equicord ZIP includes the official Equilotl CLI; the Vencord ZIP includes the official Vencord Installer CLI. Each package identifies its source and license in the included third-party notices. Review the scripts and checksums before running anything. The Equicord project does not provide support for user plugins or custom development builds.

### Credits and license

This project is derived from the Vencord-style GIF Folders work originally published by **Thunde**. Existing copyright and license notices in the source files are retained. Changes and additional maintenance should be credited separately from the original work.

The plugin is licensed under **GNU GPL version 3 or later**. See [LICENSE](LICENSE).

---

## Português (Brasil)

### Baixar a Vesper Edition

**Pacote para Windows x64:** [Abrir a página de Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

O ZIP de lançamento contém:
- Os arquivos compilados do Equicord Desktop, com o Vesper's GIF Folders integrado.
- O instalador oficial de linha de comando Equilotl, do projeto Equicord.
- Scripts para instalar e desinstalar.
- Informações da compilação, avisos de terceiros, licenças e hashes SHA-256.

**Este pacote não é um instalador independente do Discord.** Ele aplica a modificação a uma instalação existente do Discord Desktop usando o Equilotl. O pacote não inclui o próprio Discord e não cria um executável instalador próprio.

Instalação rápida:
1. Baixe o ZIP mais recente para Windows x64 na página de Releases.
2. Extraia o conteúdo em uma pasta temporária.
3. Execute `Install-VesperEdition.bat` e escolha a instalação do Discord no Equilotl.
4. Antes da aplicação, o pacote será copiado para `%LOCALAPPDATA%\VesperEdition`. Mantenha essa pasta no computador: o carregador injetado referencia os arquivos da compilação nesse local.
5. Para remover a modificação, execute `Uninstall-VesperEdition.bat` a partir da pasta instalada.

Consulte o [guia completo de instalação em português](docs/INSTALL-PT-BR.md).

Para uma versão pronta para instalar do **Vencord para Windows x64**, acesse os [releases do Vencord](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases). Para compilar o código-fonte ou usar outros sistemas, consulte o [guia do Vencord](platforms/vencord/README.md). Usuários do Kittycord podem instalar a [edição nativa para Windows x64](docs/INSTALL-KITTYCORD-PT-BR.md); o port legado de plugin personalizado está documentado no [guia da plataforma Kittycord](platforms/kittycord/README-PT-BR.md).

### Funcionalidades do plugin

A disponibilidade das funções varia conforme o cliente. A edição nativa do Kittycord integra o Vesper's GIF Folders ao gerenciador oficial de plugins do Kittycord. O port antigo de plugin personalizado continua disponível para instalações legadas.

- Crie várias pastas para organizar suas mídias salvas.
- Salve GIFs, imagens e vídeos compatíveis pelo menu de contexto do Discord.
- Importe os GIFs favoritos nativos do Discord.
- Renomeie, pesquise, reordene, mova e selecione vários itens de uma só vez.
- Armazene mídias em cache local para que os itens salvos continuem funcionando mesmo quando os links originais expirarem ou ficarem indisponíveis.
- Crie um backup JSON portátil de toda a biblioteca e restaure-o em outra instalação da Vesper Edition.
- Exporte os arquivos de mídia preservando os nomes das pastas e importe a estrutura exportada ou arquivos individuais compatíveis.
- Envie vários GIFs em sequência sem precisar fechar o gerenciador.
- Atalho de teclado para abrir ou fechar o gerenciador (Alt+G por padrão).
- Ajuste a grade, o comportamento das prévias e outras opções da interface.
- Encontre itens duplicados por URL, comparação exata de arquivos e comparação visual de quadros, quando o ambiente oferecer suporte à decodificação de imagens.
- Pesquise GIFs em alta ou por palavras-chave no GIPHY, visualize prévias e envie os resultados diretamente ao chat. Os resultados não são adicionados à biblioteca do Vesper.

Consulte o [guia de configuração e uso da pesquisa GIPHY](docs/GIPHY-SEARCH.md).

**Backup e restauração:** `Backup JSON` cria um único arquivo `.giffolders.json` portátil com a biblioteca inteira. O importador restaura mídias incorporadas de até 20 MB por arquivo; itens maiores ou indisponíveis dependem dos links originais. `Export files` salva as mídias como arquivos comuns, preservando a estrutura das pastas; use `Importar pasta exportada` para restaurar essa estrutura.

### Compatibilidade

| Alvo | Status |
| --- | --- |
| Equicord Desktop, Windows x64 | Plataforma-alvo da Vesper Edition |
| Equicord em compilação de desenvolvimento | Código do plugin compilado e testado localmente |
| Vencord Desktop, Windows x64 | Pacote Vesper Vencord pronto para instalar; código-fonte também disponível |
| Kittycord Desktop, Windows x64 | Native Kittycord Edition build target; first-party plugin build and local signed-in client validated |
| Discord Web / navegador | Sem suporte para operações nativas de arquivos |

Ao compilar o Equicord a partir do código-fonte, o plugin fica em `src/userplugins/gifFolders`. O processo de plugins personalizados está descrito no [guia oficial do Equicord](https://docs.equicord.org/installing/custom-plugin/). A edição nativa do Kittycord é compilada pelo [workflow próprio](.github/workflows/build-kittycord.yml); o port legado de plugin personalizado está documentado no [guia da plataforma Kittycord](platforms/kittycord/README-PT-BR.md).

### Código-fonte e lançamentos

O pacote Windows do Equicord é compilado pelo [GitHub Actions](.github/workflows/build-vesper-edition.yml). Um [workflow separado para Vencord](.github/workflows/build-vencord.yml) compila a versão Vencord e a empacota com o CLI oficial do Vencord para Windows x64. Um terceiro workflow, [build-kittycord.yml](.github/workflows/build-kittycord.yml), cria a distribuição nativa do Kittycord para Windows x64.

- Envie uma tag com o nome `edition-vX.Y.Z` para compilar e publicar um GitHub Release.
- Envie uma tag `vencord-vX.Y.Z` para compilar e publicar o pacote Vencord para Windows x64.
- Envie uma tag `kittycord-vX.Y.Z` para compilar e publicar o pacote nativo Kittycord para Windows x64.
- Execute qualquer um dos três workflows manualmente para gerar um artefato de teste na página Actions.
- Cada pacote registra os commits exatos do cliente e do plugin em `BUILD-INFO.txt`.

Consulte os [guias de instalação do Equicord](docs/INSTALL-PT-BR.md) e o guia da edição nativa Kittycord em [português](docs/INSTALL-KITTYCORD-PT-BR.md) ou [inglês](docs/INSTALL-KITTYCORD-EN.md).

### Privacidade e confiança

O plugin armazena os metadados das pastas e o cache de mídia localmente, usando os recursos de armazenamento do cliente. Não existe conta hospedada nem serviço de sincronização em nuvem. Consulte [PRIVACY.md](docs/PRIVACY.md).

O ZIP inclui o Equilotl oficial. O código-fonte e a licença dele são identificados nos avisos de terceiros do pacote. Confira os scripts e os hashes antes de executar qualquer componente. O projeto Equicord não oferece suporte a plugins de usuário nem a compilações personalizadas de desenvolvimento.

### Créditos e licença

Este projeto é derivado do trabalho de GIF Folders no estilo Vencord originalmente publicado por **Thunde**. Os avisos de direitos autorais e as notificações de licença existentes nos arquivos-fonte foram mantidos. Alterações e manutenção adicional devem receber créditos próprios, separados dos créditos do trabalho original.

O plugin é licenciado sob a **GNU GPL versão 3 ou posterior**. Consulte [LICENSE](LICENSE).
