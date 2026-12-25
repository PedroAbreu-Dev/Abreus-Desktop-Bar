# Islet Pulse

Uma ilha interativa para Windows, inspirada na Dynamic Island do iPhone. Este fork do [Islet](https://github.com/goprocker/Islet) mantém as ferramentas do projeto original e traz uma interface compacta para música e temporizadores.

![Player expandido do Islet Pulse com capa e controles de reprodução](docs/pulse.png)

## Como usar

Feche o Islet original pelo menu da bandeja do Windows (**Quit**). Os dois aplicativos usam a mesma posição na tela e os mesmos atalhos.

- **Em repouso**, a ilha é uma cápsula preta de 126 × 37 pixels. Clique ou mantenha o ponteiro sobre ela para ver o relógio e o temporizador.
- **Com música**, a ilha mostra a capa e o indicador de reprodução. Expanda para pausar, trocar de faixa ou arrastar a barra de progresso. Os comandos disponíveis dependem da sessão de mídia do Windows.
- **Com música e temporizador**, toque no círculo laranja para acessar o tempo sem interromper a música.
- **Para abrir o painel completo**, clique nos três pontos. Use a seta para voltar ou Esc para recolher a ilha.
- **Ctrl + Alt + N** alterna entre expandir, ocultar e mostrar. **Ctrl + Alt + M** move a ilha para outro monitor.

Em **Settings → Look → Shape**, selecione **Pulse** ou volte às formas originais. Em **Motion**, escolha a animação ou desative-a com **Off**. Os painéis herdados do Islet estão em inglês.

O Pulse guarda suas preferências em `%APPDATA%\Islet Pulse`. A inicialização com o Windows, as notificações e a integração com agentes são opcionais. Os hooks dos agentes alteram as configurações compartilhadas do Claude Code e do Codex. As atualizações deste fork são manuais.

## Executar a partir do código

Use Windows e Node.js 22.12 ou superior. No diretório do projeto, execute

```powershell
npm ci
npm start
```

Para criar o instalador por usuário em `dist`, execute `npm run dist`. Os instaladores publicados no repositório original correspondem à versão original do Islet.

## Verificação

`npm test` executa a suíte de testes. Alguns testes de integração exigem uma sessão interativa do Windows, PowerShell e permissões para configurar arquivos temporários.

`npm run test:pulse` abre o renderer do Electron com dados fictícios, verifica o tamanho das telas e o envio dos comandos do player e salva as capturas em `local/pulse-test`. O teste não controla a reprodução de mídia do computador.

## Créditos

Baseado no [Islet de goprocker](https://github.com/goprocker/Islet), sob a [licença MIT](LICENSE). Projeto independente, sem vínculo com a Apple.
