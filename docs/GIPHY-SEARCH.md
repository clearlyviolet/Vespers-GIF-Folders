# GIPHY Search in Vesper

## Português (Brasil)

O Vesper inclui uma pesquisa integrada ao GIPHY. Abra **GIPHY Search** no gerenciador para ver GIFs em alta, pesquisar por texto, visualizar prévias, carregar mais resultados e enviar um GIF diretamente para o canal atual do Discord.

### Configuração

1. **Não é necessária nenhuma configuração:** cada distribuição oficial do Vesper já inclui sua própria chave de API do GIPHY. A pesquisa funciona imediatamente após a instalação.
2. Opcionalmente, você pode informar sua própria chave para substituir a chave incluída:
   - **Equicord/Vencord:** abra **Plugins → GIF Folders → Settings** e preencha **GIPHY API Key Override (optional)**.
   - **Kittycord:** abra **Configurações → Plugins → VesperGifFoldersKittycord**, clique na engrenagem e preencha **GIPHY API Key Override (optional)**.
3. Deixe o campo vazio para continuar usando a chave integrada do Vesper. A chave personalizada, quando informada, é armazenada nas configurações locais do cliente.

Cada edição usa uma chave de aplicação própria, separada das demais plataformas. Como a API do GIPHY deve ser acessada diretamente pelo cliente, a chave padrão faz parte do pacote e pode ser inspecionada por usuários tecnicamente experientes. Ela é um identificador público de aplicação, não um segredo de servidor. Não use credenciais privadas ou chaves de serviços que exijam sigilo nesse campo.

### O que a pesquisa faz

- Mostra GIFs em alta ao abrir.
- Pesquisa por texto com debounce para reduzir chamadas repetidas.
- Exibe prévias animadas, título e atribuição do criador/fonte quando disponíveis.
- Carrega resultados adicionais por paginação.
- Envia o link do GIF no GIPHY diretamente para o canal atual. O Vesper preserva o contexto de resposta pendente quando possível.
- Exibe a marca oficial **Powered by GIPHY**.

### Limites e regras importantes

- Cada chave beta do GIPHY tem limite padrão de 100 chamadas de API por hora. Pesquisas, tendências e a obtenção inicial do identificador anônimo do cliente consomem chamadas. Para ultrapassar esse limite, o responsável pelo aplicativo precisa solicitar a aprovação de uma chave de produção no painel do GIPHY; a aprovação pode envolver cobrança.
- A classificação padrão é PG-13.
- A pesquisa depende de conexão com a internet e da disponibilidade da API do GIPHY.
- Tenor não faz parte desta integração.
- **Os resultados do GIPHY não podem ser salvos nas pastas do Vesper.** Os termos da API não permitem utilizar o conteúdo recebido para criar ou ampliar uma biblioteca/banco de GIFs, nem armazenar respostas, URLs ou cópias das mídias. Por isso, os resultados ficam apenas na interface de pesquisa e não são gravados na biblioteca, no cache local ou nos backups do Vesper.
- O botão **Enviar** compartilha o link canônico do conteúdo no GIPHY. O Vesper também envia os eventos de analytics de visualização, clique e compartilhamento usando os URLs fornecidos pelo próprio GIPHY.

Consulte os [termos da API do GIPHY](https://support.giphy.com/hc/en-us/articles/360028134111-GIPHY-API-Terms-of-Service), as [boas práticas](https://developers.giphy.com/docs/api/best-practices/) e a [documentação da API](https://developers.giphy.com/docs/api/).

## English

Vesper includes an integrated GIPHY search tool. Open **GIPHY Search** from the manager to browse trending GIFs, search by text, preview results, load additional pages, and send a GIF directly to the current Discord channel.

### Setup

1. **No setup is required:** each official Vesper distribution already includes its own GIPHY API key. Search works immediately after installation.
2. Optionally, you can provide your own key to override the bundled one:
   - **Equicord/Vencord:** open **Plugins → GIF Folders → Settings** and fill in **GIPHY API Key Override (optional)**.
   - **Kittycord:** open **Settings → Plugins → VesperGifFoldersKittycord**, click the gear, and fill in **GIPHY API Key Override (optional)**.
3. Leave the field empty to keep using Vesper's built-in key. A custom override, when provided, is stored in that client's local settings.

Each edition uses its own application key, separate from the other platforms. GIPHY requires API requests to be made directly from the client, so the bundled key is part of the package and can be inspected by technically experienced users. Treat it as a public application identifier, not a server secret. Do not put private credentials or keys for services that require secrecy in this field.

### Features

- Shows trending GIFs when opened.
- Searches text with a debounce to reduce repeated requests.
- Displays animated previews, titles, and creator/source attribution when available.
- Loads additional results through pagination.
- Sends the canonical GIPHY page link directly to the current channel. Vesper preserves a pending reply context when possible.
- Displays the official **Powered by GIPHY** mark.

### Limits and important restrictions

- Each GIPHY beta key has a default limit of 100 API calls per hour. Search, trending, and the initial anonymous customer ID request count toward that limit. To exceed it, the app owner must apply for a production key in the GIPHY dashboard; approval may involve pricing.
- The default content rating is PG-13.
- Search requires an internet connection and GIPHY API availability.
- Tenor is not part of this integration.
- **GIPHY results cannot be saved into Vesper folders.** GIPHY API terms do not allow API content to be used to create or expand a GIF library/database, or API responses, URLs, or media copies to be stored. Search results therefore remain in the search interface and are not written to the Vesper library, local media cache, or backups.
- The **Send** button shares the canonical GIPHY content link. Vesper also sends view, click, and share analytics events using the URLs supplied by GIPHY.

See the [GIPHY API Terms](https://support.giphy.com/hc/en-us/articles/360028134111-GIPHY-API-Terms-of-Service), [API best practices](https://developers.giphy.com/docs/api/best-practices/), and [API documentation](https://developers.giphy.com/docs/api/).
