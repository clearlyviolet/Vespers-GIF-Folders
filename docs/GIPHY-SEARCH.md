# GIPHY Search in Vesper

## Português (Brasil)

O Vesper inclui uma pesquisa integrada ao GIPHY. Abra **GIPHY Search** no gerenciador para ver GIFs em alta, pesquisar por texto, visualizar prévias, carregar mais resultados e enviar um GIF diretamente para o canal atual do Discord.

### Configuração

1. Crie uma aplicação e uma chave de API no [GIPHY Developers Dashboard](https://developers.giphy.com/dashboard/).
2. Use uma chave separada para cada edição/cliente Vesper, conforme a orientação do GIPHY.
3. No Equicord ou Vencord, abra as configurações do plugin **GIF Folders** e informe a chave em **GIPHY API Key**.
4. No Kittycord, abra **Configurações → Plugins**, localize **VesperGifFoldersKittycord**, clique na engrenagem do cartão e informe a chave em **GIPHY API Key**. O campo é mascarado como senha.
5. Feche e abra novamente a janela do Vesper. A busca começa com os GIFs em alta.

A chave é salva nas configurações locais do respectivo cliente e é enviada diretamente ao GIPHY nas requisições. Ela não é incorporada ao código-fonte nem enviada a um servidor do Vesper. Como as chamadas são feitas pelo próprio cliente, trate a chave como um identificador de aplicação, não como um segredo de servidor, e não a publique em commits ou capturas de tela.

### O que a pesquisa faz

- Mostra GIFs em alta ao abrir.
- Pesquisa por texto com debounce para reduzir chamadas repetidas.
- Exibe prévias animadas, título e atribuição do criador/fonte quando disponíveis.
- Carrega resultados adicionais por paginação.
- Envia o link do GIF no GIPHY diretamente para o canal atual. O Vesper preserva o contexto de resposta pendente quando possível.
- Exibe a marca oficial **Powered by GIPHY**.

### Limites e regras importantes

- Chaves beta do GIPHY têm limite padrão de 100 chamadas de API por hora. Pesquisas, tendências e a obtenção inicial do identificador anônimo do cliente consomem chamadas.
- A classificação padrão é PG-13.
- A pesquisa depende de conexão com a internet e da disponibilidade da API do GIPHY.
- Tenor não faz parte desta integração.
- **Os resultados do GIPHY não podem ser salvos nas pastas do Vesper.** Os termos da API não permitem utilizar o conteúdo recebido para criar ou ampliar uma biblioteca/banco de GIFs, nem armazenar respostas, URLs ou cópias das mídias. Por isso, os resultados ficam apenas na interface de pesquisa e não são gravados na biblioteca, no cache local ou nos backups do Vesper.
- O botão **Enviar** compartilha o link canônico do conteúdo no GIPHY. O Vesper também envia os eventos de analytics de visualização, clique e compartilhamento usando os URLs fornecidos pelo próprio GIPHY.

Consulte os [termos da API do GIPHY](https://support.giphy.com/hc/en-us/articles/360028134111-GIPHY-API-Terms-of-Service), as [boas práticas](https://developers.giphy.com/docs/api/best-practices/) e a [documentação da API](https://developers.giphy.com/docs/api/).

## English

Vesper includes an integrated GIPHY search tool. Open **GIPHY Search** from the manager to browse trending GIFs, search by text, preview results, load additional pages, and send a GIF directly to the current Discord channel.

### Setup

1. Create an application and an API key in the [GIPHY Developers Dashboard](https://developers.giphy.com/dashboard/).
2. Use a separate key for each Vesper client/edition, as required by GIPHY's platform guidance.
3. In Equicord or Vencord, open the **GIF Folders** plugin settings and enter the key in **GIPHY API Key**.
4. In Kittycord, open **Settings → Plugins**, find **VesperGifFoldersKittycord**, click the gear on its plugin card, and enter the key in **GIPHY API Key**. The field is masked as a password.
5. Close and reopen the Vesper window. Trending GIFs load automatically.

The key is stored in that client's local plugin settings and sent directly to GIPHY with API requests. It is not compiled into source code or sent to a Vesper server. Because requests are made from the client, treat the key as an application identifier rather than a server secret, and do not publish it in commits or screenshots.

### Features

- Shows trending GIFs when opened.
- Searches text with a debounce to reduce repeated requests.
- Displays animated previews, titles, and creator/source attribution when available.
- Loads additional results through pagination.
- Sends the canonical GIPHY page link directly to the current channel. Vesper preserves a pending reply context when possible.
- Displays the official **Powered by GIPHY** mark.

### Limits and important restrictions

- GIPHY beta keys have a default limit of 100 API calls per hour. Search, trending, and the initial anonymous customer ID request count toward that limit.
- The default content rating is PG-13.
- Search requires an internet connection and GIPHY API availability.
- Tenor is not part of this integration.
- **GIPHY results cannot be saved into Vesper folders.** GIPHY API terms do not allow API content to be used to create or expand a GIF library/database, or API responses, URLs, or media copies to be stored. Search results therefore remain in the search interface and are not written to the Vesper library, local media cache, or backups.
- The **Send** button shares the canonical GIPHY content link. Vesper also sends view, click, and share analytics events using the URLs supplied by GIPHY.

See the [GIPHY API Terms](https://support.giphy.com/hc/en-us/articles/360028134111-GIPHY-API-Terms-of-Service), [API best practices](https://developers.giphy.com/docs/api/best-practices/), and [API documentation](https://developers.giphy.com/docs/api/).
