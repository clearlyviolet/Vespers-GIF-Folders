# Vesper's GIF Folders para Kittycord

**Status: port experimental de plugin personalizado para Kittycord.** A implementação utiliza o carregador documentado de arquivos `.plugin.js` e as APIs de DataStore, Webpack, modal, menus, botão da barra de mensagem e envio de mensagens do Kittycord. O formato de biblioteca do Equicord/Vencord foi mantido para compatibilidade de backups e migração.

## Funcionalidades

- Salvar imagens, GIFs, embeds GIFV e vídeos pelos menus de contexto das mensagens, em pastas existentes ou novas.
- Excluir uma mídia salva de uma ou várias pastas diretamente pelo menu de contexto da mensagem.
- Abrir a biblioteca pelo botão da barra de mensagem, pelo toolbox do Kittycord ou por `Alt+G`.
- Enviar clicando diretamente na prévia, seguindo o comportamento do Equicord/Vencord. Segure o modificador configurado (Ctrl/Cmd por padrão) para enviar sem fechar o gerenciador.
- Preservar a referência de resposta pendente e a preferência de mencionar o autor ao enviar um link ou anexo.
- Pesquisar em todas as pastas, criar/renomear/excluir pastas, reordenar pastas e mídias por arraste e mover um ou vários itens.
- Selecionar várias mídias, detectar duplicados por URL, SHA-256 e amostras visuais de quadros, revisar resultados e excluir ou mover em lote.
- Usar o menu nativo de configurações do Kittycord para idioma (English/Português), ícone da barra de mensagem, modificador de envio instantâneo, animações da interface, prévias pausadas, redimensionamento livre, tamanho mínimo, colunas da grade, cache, limite de cache e limpeza.
- Importar arquivos locais individuais ou estruturas de diretórios. Os arquivos importados ficam no IndexedDB do Kittycord e são fixados até que sua última referência na biblioteca seja removida.
- Importar os favoritos nativos de GIF do Discord quando o armazenamento de favoritos já tiver sido carregado.
- Exportar backup completo em JSON v2, exportar uma pasta ou exportar arquivos de mídia individualmente. A exportação de diretórios usa a File System Access API quando disponível e, caso contrário, baixa os arquivos separadamente.
- Criar cópias menores usando o encoder original: GIF animado para GIF otimizado (Rápido ou Melhor qualidade), imagens estáticas para WebP e vídeos para WebM. O original é mantido e a cópia menor aparece ao lado dele.
- Manter o índice do cache em memória e no IndexedDB. Um LRU de Blobs em memória evita leituras repetidas; o cache persistente possui limite LRU, enquanto arquivos importados/comprimidos/restaurados de backup ficam fixados.
- Reiniciar prévias com loop finito, pausar GIF/WebP com um primeiro quadro decodificado quando suportado, renovar URLs expiradas de anexos do Discord em lotes e recorrer à URL original quando o cache local não puder ser usado.
- Migrar três formatos anteriores de cache para o layout atual de Blob/metadados. Cada item antigo só é removido após a gravação e verificação do novo Blob.

## Compatibilidade e limites

- Os dados da biblioteca continuam usando a chave compartilhada `GifFolders_data_v3` e o formato JSON `GifFoldersExport` versão 2.
- Plugins personalizados do Kittycord não possuem a mesma API nativa de sistema de arquivos do Equicord/Vencord. O armazenamento persistente usa o DataStore do Kittycord (IndexedDB); importação/exportação usa APIs de arquivos do navegador.
- O limite local de cache/importação por arquivo é de 20 MiB. O limite de importação JSON é de 200 MiB. Permissões e limites de upload do Discord continuam valendo.
- Um proxy do Discord que ofereça somente uma miniatura WebP estática não é reenviado como se fosse um GIF animado. O plugin prioriza o anexo original ou uma variante validada com `animated=true`; se nenhuma estiver disponível, usa o link compartilhável.
- O cache de rede é uma otimização opcional. Falhas de rede/CORS/política do cliente mantêm o link original utilizável e ativam um circuito de proteção para novas tentativas após falhas consecutivas.
- Algumas APIs do navegador (especialmente `ImageDecoder`, `MediaRecorder` e seletores de diretório) variam conforme a versão do Chromium/runtime. As funções degradam de forma controlada quando não estão disponíveis.

## Validação local

O plugin é validado como JavaScript independente e passa por testes de ciclo de vida e interação para persistência das configurações, salvamento/exclusão pelo menu de contexto, envio ao clicar, respostas pendentes, seleção/movimentação/exclusão em lote, detecção de duplicados, reordenação de pastas/mídias, importação/exportação, favoritos do Discord, migração de cache legado, expulsão/limpeza de cache e compressão GIF/WebP/WebM. Uma instalação do Kittycord no Discord PTB é usada para validação visual e do carregador. Os testes automatizados não substituem uma verificação final no cliente autenticado após cada atualização da plataforma.

## Instalação

1. No Kittycord, abra **Configurações → Plugins**.
2. Ative **Custom Plugins** e abra a pasta de plugins personalizados.
3. Copie `Vesper-GIF-Folders.plugin.js` para essa pasta.
4. Recarregue o Kittycord com `Ctrl+R`.
5. Ative **VesperGifFoldersKittycord** em **Configurações → Plugins → Show Custom**.

O plugin declara a dependência `ChatInputButtonAPI`; o gerenciador do Kittycord habilita essa dependência automaticamente.
