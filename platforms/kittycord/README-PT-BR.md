# Vesper's GIF Folders para Kittycord

O Vesper's GIF Folders está disponível no Kittycord como um plugin personalizado. Não é necessário compilar uma versão modificada do Kittycord nem usar um instalador separado.

## Instalação

1. Abra o Kittycord normalmente.
2. Acesse **Configurações → Plugins**.
3. Ative **Custom Plugins**.
4. Clique em **Open plugins folder**.
5. Copie o arquivo `Vesper-GIF-Folders.plugin.js` para essa pasta.
6. Pressione **Ctrl+R** para recarregar o Kittycord.
7. Em **Configurações → Plugins**, selecione **Show Custom** e ative **VesperGifFoldersKittycord**.

O plugin usa o carregador oficial de plugins personalizados do Kittycord. Ele não modifica os arquivos do Discord, não substitui o instalador do Kittycord e não exige um executável próprio.

## Utilização

- Clique com o botão direito em um GIF, imagem ou vídeo compatível de uma mensagem e escolha **Save to Vesper's GIF Folders**.
- Use o botão **GIF** na barra de mensagem ou a ação **Open Vesper's GIF Folders** na área de ferramentas para abrir o gerenciador.
- Use **Alt+G** para abrir ou fechar o gerenciador.
- Clique na prévia de uma mídia salva para enviá-la ao chat ativo. Segure Ctrl (ou Cmd no macOS) ao clicar para enviar sem fechar o gerenciador.
- Renomeie ou remova mídias e crie, renomeie ou exclua pastas.
- Use **Backup JSON** e **Import JSON** para transportar sua biblioteca entre as versões compatíveis da Vesper.

## Compatibilidade de backups

O port Kittycord usa a mesma chave de biblioteca `GifFolders_data_v3` e a mesma estrutura JSON `GifFoldersExport` versão 2 das edições Equicord e Vencord. Portanto, é possível transportar um backup JSON entre esses ports.

O cache de mídia fica no IndexedDB DataStore do Kittycord e usa os mesmos prefixos de registros e hashes de URL das outras versões. Como o ambiente de plugins personalizados não oferece o helper nativo `native.ts`, o cache depende de o Kittycord conseguir buscar a URL da mídia. Se a busca for bloqueada por restrições do cliente ou do servidor, o item continua salvo pelo link original e será incluído como item sem mídia incorporada no backup. Uma falha de cache não apaga o item da pasta.

O limite de importação é 200 MB. Mídias incorporadas são restauradas apenas quando cada arquivo tem até 20 MB. Itens maiores ainda podem ser importados como links.

## Requisitos e limitações

- Kittycord Desktop com **Custom Plugins** ativado.
- O cache local é de melhor esforço e depende de a URL de mídia poder ser acessada pelo ambiente do Kittycord.
- Clicar na prévia envia a mídia diretamente: GIFs de provedores usam o link original, enquanto anexos do Discord são enviados a partir dos bytes do anexo original quando disponíveis. Miniaturas WebP estáticas do proxy são rejeitadas para evitar o reenvio de GIFs congelados. Os limites de upload e as permissões do canal continuam valendo.
- Este é um plugin personalizado `.plugin.js`, não uma versão independente do Kittycord, extensão de navegador ou instalador do Discord.

## Estado da validação

A compilação local de QA do Kittycord encontrou e carregou este `.plugin.js`, executou seu ciclo `start()` no estágio Init e registrou os patches de menu de contexto. Os testes automatizados cobrem a inicialização antes de React estar disponível, a renderização do gerenciador, a persistência das pastas, o salvamento de anexos preservando a URL DOM com `animated=true`, a migração de URLs antigas de proxy, o envio ao clicar na prévia, os links de provedores, o upload dos anexos animados originais do Discord e a rejeição de miniaturas WebP estáticas do cache. Ainda falta testar um envio real em um chat autenticado.

## Código-fonte e licença

O código do plugin está em `Vesper-GIF-Folders.plugin.js`. O trabalho original de GIF Folders é creditado a Thunde; a adaptação para Kittycord é mantida no projeto Vesper.

O plugin é licenciado sob GNU GPL versão 3 ou posterior. Consulte o arquivo `LICENSE`.

O port usa a API documentada de plugins personalizados do Kittycord. Kittycord é um projeto independente e não é afiliado nem endossa este plugin.
