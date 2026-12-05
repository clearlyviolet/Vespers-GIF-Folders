# Vesper's GIF Folders para Kittycord - Windows x64

A distribuição nativa do Kittycord inclui o Vesper's GIF Folders como um plugin de primeira classe do Kittycord. Ela é separada do port legado de plugin personalizado.

## Requisitos

- Windows 10 ou Windows 11, 64 bits.
- Uma instalação comum do Discord Desktop (Stable, PTB ou Canary) em %LOCALAPPDATA%.
- Discord completamente fechado durante a instalação, atualização ou desinstalação.

A versão do Discord da Microsoft Store não é compatível, pois os arquivos do aplicativo são isolados e somente leitura.

## Instalação

1. Abra a página de [releases do Vesper's GIF Folders](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases).
2. Baixe o arquivo Vesper-Kittycord-Windows-x64 ZIP mais recente.
3. Extraia todo o ZIP para uma pasta temporária.
4. Feche o Discord, Discord PTB e Discord Canary, caso estejam abertos.
5. Execute Install-VesperKittycord.bat. Não é necessário executar como administrador.
6. Escolha a instalação do Discord que deseja modificar. Digite A para aplicar em todas as instalações detectadas.
7. Abra o Discord novamente.
8. Entre em **Configurações → Plugins**, encontre VesperGifFoldersKittycord e habilite-o. O Kittycord habilitará automaticamente a dependência obrigatória ChatInputButtonAPI.
9. Pressione **Alt+G** para abrir o gerenciador do Vesper.

## Arquivos e dados

O instalador copia o cliente compilado para:

%LOCALAPPDATA%\VesperKittycord\desktop.asar

Mantenha a pasta VesperKittycord enquanto a versão personalizada do Kittycord estiver instalada. O carregador injetado utiliza o pacote armazenado nesse local.

O plugin usa o diretório normal de dados por usuário do Kittycord. Ele mantém a chave de biblioteca GifFolders_data_v3 e as chaves do cache de mídia utilizadas pelo port anterior para Kittycord, permitindo reutilizar uma biblioteca existente. O instalador não move nem exclui configurações, temas, plugins ou mídias do Vesper.

## Atualização

1. Baixe e extraia o ZIP mais recente do Vesper Kittycord.
2. Feche todos os clientes Discord modificados.
3. Execute Install-VesperKittycord.bat novamente e selecione as mesmas instalações.

O instalador verifica o SHA-256 do ASAR antes de copiá-lo e preserva o arquivo original do Discord. O atualizador interno do Kittycord fica desativado nesta distribuição porque o repositório Vesper publica diferentes clientes de desktop (Equicord, Vencord e Kittycord) em canais de release separados. As atualizações são distribuídas pelo pacote de release do Vesper Kittycord.

## Desinstalação

1. Feche o cliente Discord modificado.
2. Execute Uninstall-VesperKittycord.bat.
3. Selecione a(s) instalação(ões) que deseja restaurar.
4. Escolha se deseja remover também o pacote compilado compartilhado.

O desinstalador restaura o arquivo original do Discord quando uma versão mais recente do Discord não o substituiu. Ele não exclui %APPDATA%\Kittycord, configurações, temas, plugins personalizados nem a biblioteca de GIFs do Vesper.

## Solução de problemas

**O instalador informa que o Discord está aberto.** Feche todas as janelas e encerre o Discord pela bandeja do sistema. Depois execute o instalador novamente. O instalador não encerra processos automaticamente.

**O instalador não encontra o Discord.** Abra a versão desktop tradicional uma vez, feche-a e tente novamente. Instalações isoladas da Microsoft Store não são compatíveis.

**O Vesper não aparece em Plugins.** Confirme que o pacote nativo foi instalado, reinicie o Discord e procure VesperGifFoldersKittycord em Configurações → Plugins. O arquivo personalizado antigo não deve ser carregado simultaneamente com o pacote nativo.

**O Discord atualizou e o Kittycord desapareceu.** Feche o Discord e execute Install-VesperKittycord.bat novamente. O instalador detecta a versão mais recente do Discord e reaplica o carregador do Vesper.

## Compatibilidade, licença e aviso

Este pacote é uma compilação personalizada do Kittycord Desktop para Windows x64. Ele modifica uma instalação existente do Discord Desktop; não inclui o Discord e não é um instalador independente do Discord.

Vesper e Kittycord são projetos licenciados sob GPL-3.0-or-later. Os commits exatos do código-fonte e as licenças estão incluídos no ZIP. Discord é uma marca registrada da Discord Inc. Este projeto é independente e não possui afiliação ou endosso da Discord Inc.

Modificações do cliente Discord contrariam os Termos de Serviço do Discord. O uso fica a seu critério.
