# Vesper's GIF Folders para Kittycord

Existem duas opções de integração com o Kittycord. A **distribuição nativa para Windows x64** é a opção recomendada para as versões atuais do Kittycord. O antigo port de plugin personalizado continua disponível para quem precisa do carregador legado.

## Kittycord Native Edition (recomendada)

A edição nativa compila o Vesper's GIF Folders diretamente no registro oficial de plugins do Kittycord. Ela utiliza o DataStore, gerenciador de configurações, API da barra de mensagens, modais, menus de contexto e PluginManager nativos.

**Download:** [Releases do Vesper's GIF Folders](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

**Instalação:** siga o [guia da edição nativa para Windows x64](../../docs/INSTALL-KITTYCORD-PT-BR.md).

O pacote nativo inclui:
- ID do plugin nativo: VesperGifFoldersKittycord.
- Menu de configurações nativo com inglês e português (Brasil).
- Botão na barra de mensagens, ação no Toolbox e atalho Alt+G.
- Salvamento pelo menu de contexto de imagens, GIFs, embeds GIFV e vídeos compatíveis.
- Gerenciamento de pastas, reordenação por arraste, pesquisa, seleção múltipla, detecção de duplicados e operações em lote.
- Importação/exportação de mídias, importação dos favoritos de GIF do Discord, backup/restauração JSON, compressão e cache local.
- Compatibilidade com a biblioteca e o cache da versão anterior do port personalizado para Kittycord.
- Pesquisa integrada do GIPHY com GIFs em alta, pesquisa por texto, prévias e envio direto ao chat. Os resultados do GIPHY não são salvos na biblioteca do Vesper.

Consulte o [guia de configuração e uso da pesquisa GIPHY](../../docs/GIPHY-SEARCH.md).

O workflow do GitHub Actions é [build-kittycord.yml](../../.github/workflows/build-kittycord.yml). Ele baixa uma revisão fixa do código-fonte do Kittycord, adiciona o plugin nativo, executa verificação de tipos e lint, compila um pacote standalone e cria um ZIP instalável para Windows x64.

As tags de release usam o padrão kittycord-vX.Y.Z. Executar o workflow manualmente cria um artefato de teste no Actions sem publicar um release.

A distribuição nativa usa o diretório normal de dados do Kittycord. O instalador preserva %APPDATA%\Kittycord e a biblioteca do Vesper. O cliente compilado fica em %LOCALAPPDATA%\VesperKittycord.

## Port legado de plugin personalizado

A integração experimental original continua disponível para instalações que usam plugins personalizados:

- Código-fonte: Vesper-GIF-Folders.plugin.js
- Carregador: sistema de plugins personalizados .plugin.js do Kittycord.

### Instalação legada

1. No Kittycord, abra **Configurações → Plugins**.
2. Ative **Custom Plugins** e abra a pasta de plugins personalizados.
3. Copie Vesper-GIF-Folders.plugin.js para essa pasta.
4. Recarregue o Kittycord com Ctrl+R.
5. Ative VesperGifFoldersKittycord em Configurações → Plugins → Show Custom.

Não carregue o arquivo legado .plugin.js ao mesmo tempo que a distribuição nativa. As duas implementações usam as mesmas chaves da biblioteca do Vesper e não devem funcionar simultaneamente.
