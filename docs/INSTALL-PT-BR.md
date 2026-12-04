# Instalação da Vesper Edition (Windows x64)

A Vesper Edition é uma compilação personalizada do Equicord Desktop com o Vesper's GIF Folders integrado.

> **Importante:** o pacote não inclui o Discord. Ele usa o Equilotl oficial para aplicar o Equicord a uma instalação já existente do Discord Desktop. Modificações de clientes são de terceiros e podem contrariar os termos do Discord. Use por sua conta e risco.

## Antes de começar

- Windows 10 ou 11, 64 bits.
- Discord Desktop instalado.
- Conexão com a internet para baixar o pacote e receber atualizações do Discord.
- Feche documentos e atividades importantes antes de aplicar a modificação.

## Instalar

1. Abra a [página de Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases).
2. Baixe o arquivo `Vesper-Edition-Windows-x64-*.zip) da versão desejada.
3. Extraia o ZIP para uma pasta temporária.
4. Opcional, mas recomendado: confira o SHA-256 do ZIP usando o arquivo `.sha256.txt` disponibilizado na mesma Release.
5. Execute `Install-VesperEdition.bat`.
6. O script copia os arquivos para `%LOCALAPPDATA%\VesperEdition` e inicia o Equilotl oficial.
7. No Equilotl, escolha a instalação do Discord que deseja modificar e confirme.
8. Aguarde a conclusão. O Equilotl pode fechar e reabrir o Discord.

**Não apague nem mova `%LOCALAPPDATA%\VesperEdition` após a instalação.** O carregador aplicado ao Discord referencia o caminho absoluto dos arquivos compilados nessa pasta. Se você mover ou remover essa pasta, o Equicord poderá deixar de iniciar corretamente.

## Atualizar

1. Baixe e extraia a versão nova do ZIP.
2. Execute o novo `Install-VesperEdition.bat`.
3. O script substitui os arquivos da pasta fixa `%LOCALAPPDATA%\VesperEdition` e abre o Equilotl para aplicar a compilação atualizada.

Faça backup dos dados importantes antes de atualizar. Os dados e o cache do plugin são mantidos no armazenamento local do cliente, mas backups continuam sendo recomendados.

## Fazer backup e restaurar a biblioteca

1. Abra o Vesper's GIF Folders no Discord.
2. Use **Backup JSON** para criar um único arquivo `.giffolders.json` com a biblioteca inteira. Ao restaurar, mídias incorporadas de até 20 MB por arquivo são armazenadas localmente; itens maiores ou indisponíveis dependem dos links originais.
3. Na instalação de destino, use **De arquivo** e selecione o backup JSON.
4. Para exportar mídias como arquivos comuns, use **Export files**. Depois, selecione a pasta exportada com **Importar pasta exportada** para recriar a estrutura de pastas.

Guarde o arquivo JSON ou a pasta exportada em um local seguro. Os backups não são enviados para a nuvem automaticamente.

## Desinstalar

1. Abra a pasta `%LOCALAPPDATA%\VesperEdition`.
2. Execute `Uninstall-VesperEdition.bat`.
3. Confirme a instalação do Discord a ser restaurada no Equilotl.
4. Depois que a desinstalação terminar, o script oferece remover os arquivos da Vesper Edition.

A desinstalação do Equicord não é o mesmo que desinstalar o Discord. O Equilotl restaura o arquivo original do cliente.

## Verificar integridade

O pacote inclui `SHA256SUMS.txt), com hashes dos arquivos internos, e cada Release publica um arquivo `.sha256.txt` para o ZIP. No PowerShell, você pode conferir o hash do download com:

```powershell
Get-FileHash .\Vesper-Edition-Windows-x64-*.zip -Algorithm SHA256
```

Compare o resultado com o conteúdo do arquivo SHA-256 publicado na mesma Release.

## Solução de problemas

- **Discord não encontrado:** confira se o Discord Desktop está instalado. No Equilotl, use a seleção de localização personalizada se necessário.
- **A compilação não inicia depois de mover a pasta:** reinstale usando `Install-VesperEdition.bat` a partir de um ZIP extraído novamente. Mantenha a pasta fixa `%LOCALAPPDATA%\VesperEdition`.
- **Falha ao substituir arquivos:** feche completamente o Discord e tente novamente.
- **Plugin não aparece:** confirme se o pacote foi gerado com sucesso e consulte `BUILD-INFO.txt` no pacote.
- **Erro após uma atualização do Discord:** execute novamente o instalador da Vesper Edition para reparar a aplicação.

## Transparência do pacote

O ZIP contém o payload de desktop compilado pelo Equicord e o binário oficial do Equilotl. Ele não contém o aplicativo Discord completo e não é um instalador independente. O código-fonte do plugin, do Equicord e do Equilotl é disponibilizado publicamente nos repositórios identificados em `SOURCE-CODE.txt` e `THIRD-PARTY-NOTICES.txt`.
