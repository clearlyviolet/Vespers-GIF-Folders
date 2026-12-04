# Vesper's GIF Folders

[English](#english) · [Português (Brasil)](#português-brasil)

---

## English

A custom Discord plugin that turns the built-in GIF collection into an organized personal library.

Save GIFs, images, and videos into named folders, search and rename entries, rearrange your collection, cache media locally, and export backups.

> **Status:** Community user plugin. Not an official Equicord or Vencord plugin. Use at your own discretion and review the source before installing.

## Features

- Create multiple folders for saved media.
- Save GIFs, images, and supported video files from Discord context menus.
- Import Discord's native GIF favorites.
- Rename, search, reorder, move, and bulk-select saved items.
- Cache media locally so saved items can continue working when source links expire or become unavailable.
- Export and import folder data, and export media files for backup.
- Send several GIFs in succession without closing the manager.
- Keyboard shortcut to open or close the manager (Alt+G by default).
- Adjustable grid layout, preview behavior, and interface options.
- Find duplicate entries using URL, exact-file, and visual-frame comparisons where the runtime supports image decoding.

## Compatibility

| Client | Status |
| --- | --- |
| Equicord Desktop | Developed and tested here |
| Vencord Desktop | Uses Vencord-style plugin APIs and includes a `native.ts` helper, but a clean Vencord build has not yet been independently validated |
| Web/browser clients | Not supported for native file operations; some browser-only behavior may work with reduced functionality |

The plugin uses the shared Vencord-style plugin structure (`index.tsx`, `styles.css`, and `native.ts`). Compatibility can still vary with client versions and API changes.

## Installation: Equicord

### Easiest option: UserPluginInstaller

1. Use an Equicord development build with `UserPluginInstaller` enabled.
2. Open the repository page or share its GitHub repository link in a Discord message.
3. Click **Install Plugin** when the installer offers it.
4. Review the plugin metadata and warnings, then confirm.
5. Restart or refresh Discord if prompted.

The Equicord UserPluginInstaller is only available in development builds and requires a supported desktop environment (Discord Desktop or Vesktop).

### Manual installation

1. Build Equicord from source by following the [Equicord custom plugin guide](https://docs.equicord.org/installing/custom-plugin/).
2. Clone this repository into `src/userplugins/gifFolders` inside your Equicord source directory.
3. Build Equicord:
   ```sh
   pnpm build
   ```
4. Restart Discord.

For development-only plugins and the UserPluginInstaller, use the build mode documented by Equicord:
```sh
pnpm build --dev
```

## Installation: Vencord

Vencord custom plugins require a Vencord build from source. Follow the [official custom plugin instructions](https://docs.vencord.dev/installing/custom-plugins/), then place this repository in `src/userplugins/gifFolders` and rebuild.

**Important:** Vencord compatibility has not yet been verified against a clean, current Vencord checkout. Some features rely on native plugin helpers and may need adaptation if Vencord's IPC/plugin APIs differ from the Equicord version used during development.

## Updating

For a manual installation, pull the latest repository changes into the plugin folder and rebuild the client. The Equicord UserPluginInstaller may also offer an update flow depending on the installed build.

## Data and privacy

Saved folder metadata and cache data are stored locally through the client’s DataStore/native storage facilities. Media downloads are requested from the URLs associated with saved entries when caching or exporting. The plugin does not provide a hosted account or cloud synchronization service.

Back up your folders before changing client installations or removing the plugin.

## Troubleshooting

- Make sure the folder is named `gifFolders` and the entry file is `index.tsx`.
- Make sure the plugin is inside `src/userplugins/`, not the official plugin directory.
- Rebuild the client after adding or updating the plugin.
- If a media link has expired, try re-saving the media from Discord.
- If a feature fails after a client update, check the client console for plugin errors.

## Credits and license

This project is derived from the Vencord-style GIF Folders work originally published by **Thunde**. Existing copyright and license notices in the source files are retained. Changes and additional maintenance should be credited separately from the original work.

Licensed under **GNU GPL version 3 or later**. See [LICENSE](LICENSE) for the full license text.

---

## Português (Brasil)

Um plugin personalizado para Discord que transforma a coleção integrada de GIFs em uma biblioteca pessoal e organizada.

Salve GIFs, imagens e vídeos em pastas nomeadas, pesquise e renomeie itens, reorganize sua coleção, armazene mídias em cache local e exporte cópias de segurança.

> **Status:** Plugin comunitário. Não é um plugin oficial do Equicord nem do Vencord. Use por sua conta e risco e confira o código-fonte antes de instalar.

## Funcionalidades

- Crie várias pastas para organizar suas mídias salvas.
- Salve GIFs, imagens e formatos de vídeo compatíveis pelo menu de contexto do Discord.
- Importe os GIFs favoritos nativos do Discord.
- Renomeie, pesquise, reordene, mova e selecione vários itens de uma só vez.
- Armazene mídias em cache local para que os itens salvos continuem funcionando mesmo quando os links originais expirarem ou ficarem indisponíveis.
- Exporte e importe os dados das pastas e exporte os arquivos de mídia para criar backups.
- Envie vários GIFs em sequência sem precisar fechar o gerenciador.
- Atalho de teclado para abrir ou fechar o gerenciador (Alt+G por padrão).
- Ajuste a grade, o comportamento das prévias e outras opções da interface.
- Encontre itens duplicados por URL, comparação exata de arquivos e comparação visual de quadros, quando o ambiente oferecer suporte à decodificação de imagens.

## Compatibilidade

| Cliente | Status |
| --- | --- |
| Equicord Desktop | Desenvolvido e testado neste ambiente |
| Vencord Desktop | Usa APIs de plugin no estilo Vencord e inclui o auxiliar `native.ts`, mas ainda não foi validado de forma independente em uma compilação limpa do Vencord |
| Clientes Web/navegador | Não há suporte para operações nativas de arquivos; alguns recursos limitados do navegador podem funcionar |

O plugin utiliza a estrutura compartilhada de plugins no estilo Vencord (`index.tsx`, `styles.css` e `native.ts`). A compatibilidade ainda pode variar conforme as versões dos clientes e mudanças nas APIs.

## Instalação: Equicord

### Opção mais simples: UserPluginInstaller

1. Utilize uma compilação de desenvolvimento do Equicord com o `UserPluginInstaller` habilitado.
2. Abra a página do repositório ou envie o link do repositório no GitHub em uma mensagem do Discord.
3. Clique em **Install Plugin** quando o instalador apresentar essa opção.
4. Confira os metadados e os avisos do plugin e confirme a instalação.
5. Reinicie ou atualize o Discord caso seja solicitado.

O UserPluginInstaller do Equicord está disponível apenas em compilações de desenvolvimento e requer um ambiente desktop compatível (Discord Desktop ou Vesktop).

### Instalação manual

1. Compile o Equicord a partir do código-fonte seguindo o [guia oficial de plugins personalizados do Equicord](https://docs.equicord.org/installing/custom-plugin/).
2. Clone este repositório na pasta `src/userplugins/gifFolders`, dentro do diretório do código-fonte do Equicord.
3. Compile o Equicord:
   ```sh
   pnpm build
   ```
4. Reinicie o Discord.

Para plugins exclusivos de desenvolvimento e para usar o UserPluginInstaller, utilize o modo de compilação documentado pelo Equicord:
```sh
pnpm build --dev
```

## Instalação: Vencord

Plugins personalizados do Vencord exigem uma compilação do Vencord a partir do código-fonte. Siga as [instruções oficiais para instalar plugins personalizados](https://docs.vencord.dev/installing/custom-plugins/), coloque este repositório em `src/userplugins/gifFolders` e compile novamente.

**Importante:** a compatibilidade com o Vencord ainda não foi verificada em uma cópia limpa e atual do projeto. Alguns recursos dependem de auxiliares nativos do plugin e podem precisar de adaptações caso as APIs de IPC ou de plugins do Vencord sejam diferentes das utilizadas na versão do Equicord durante o desenvolvimento.

## Atualização

Em uma instalação manual, obtenha as alterações mais recentes deste repositório na pasta do plugin e compile o cliente novamente. Dependendo da versão instalada, o UserPluginInstaller do Equicord também poderá oferecer uma opção de atualização.

## Dados e privacidade

Os metadados das pastas salvas e os dados do cache são armazenados localmente por meio dos recursos DataStore/armazenamento nativo do cliente. Ao armazenar em cache ou exportar mídias, o plugin faz solicitações aos endereços associados aos itens salvos. O plugin não oferece conta hospedada nem serviço de sincronização em nuvem.

Faça backup das suas pastas antes de trocar a instalação do cliente ou remover o plugin.

## Solução de problemas

- Confira se a pasta se chama `gifFolders` e se o arquivo de entrada é `index.tsx`.
- Verifique se o plugin está dentro de `src/userplugins/`, e não no diretório de plugins oficiais.
- Compile o cliente novamente depois de adicionar ou atualizar o plugin.
- Se um link de mídia tiver expirado, tente salvar a mídia novamente pelo Discord.
- Se algum recurso parar de funcionar após uma atualização do cliente, confira os erros do plugin no console do cliente.

## Créditos e licença

Este projeto é derivado do trabalho de GIF Folders no estilo Vencord originalmente publicado por **Thunde**. Os avisos de direitos autorais e as notificações de licença existentes nos arquivos-fonte foram mantidos. Alterações e manutenção adicional devem receber créditos próprios, separados dos créditos do trabalho original.

Licenciado sob a **GNU GPL versão 3 ou posterior**. Consulte o arquivo [LICENSE](LICENSE) para ler o texto completo da licença.
