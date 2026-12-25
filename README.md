# Abreus Desktop Bar

Uma barra de menus para Windows com um recorte preto integrado ao topo da tela. No centro, o recorte se expande para mostrar o player, o relógio e os temporizadores. Os menus e os controles continuam acessíveis nas laterais.

![Barra escura em um desktop com o player aberto](docs/desktop-bar.jpg)

![Barra clara em um notebook com música e temporizador](docs/notebook-bar.jpg)

As capturas mostram a interface do aplicativo em um teste com dados simulados.

## Primeira abertura

Feche o Islet ou o Pulse pelo menu da bandeja (**Quit**) para liberar os atalhos. Abra **Abreus Desktop Bar**, escolha as integrações desejadas e clique em **Iniciar a barra**. O aplicativo salva as preferências em `%APPDATA%\Abreus Desktop Bar`.

- **Menu A** abre os ajustes, informações do sistema, busca e opções de monitor. O nome ao lado identifica o aplicativo em foco. Os menus são da própria barra.
- **Recorte central** mostra os controles de mídia quando há reprodução e atalhos para notas, arquivos e controles quando está em repouso. Expanda com um clique ou mantenha o ponteiro sobre o recorte. Use Esc para recolher.
- **Indicadores** dão acesso à Central de Controle, ao volume e à busca. Clique na data para consultar o calendário.
- **Ctrl + Alt + N** alterna entre expandir, ocultar e mostrar. **Ctrl + Alt + M** move a barra para o próximo monitor.

## Desktop e notebook

O modo automático lê o tipo de gabinete e a categoria do computador informados pelo Windows. Se esses dados estiverem ausentes, verifica a presença de bateria. Quando o Windows não consegue identificar o equipamento, a barra usa uma apresentação neutra. Em **A → Ajustes da barra → Aparência → Tipo de computador**, é possível fixar o modo manualmente.

No desktop, o indicador exibe o uso da CPU. No notebook, a barra exibe a carga quando houver uma bateria reconhecida e disponibiliza controles de brilho e tampa em máquinas compatíveis. A escolha entre aparência clara e escura é independente do tipo de computador.

## Integração com o Windows

No formato **MacBook**, o aplicativo usa uma AppBar para reservar a faixa superior do monitor escolhido. Ocultar ou encerrar a barra libera a reserva. Se o Windows bloquear o componente nativo, a barra pode se sobrepor às janelas. A opção **Reservar espaço no topo** permite desativar a reserva.

Os demais formatos exibem apenas a ilha. A inicialização com o Windows, a exibição de notificações e os hooks do Claude Code e do Codex são opcionais. Os hooks alteram as configurações compartilhadas desses aplicativos. As atualizações da barra são manuais. Parte dos painéis herdados ainda está em inglês.

## Desenvolvimento

Use Windows, PowerShell e Node.js 22.12 ou superior. No diretório do projeto, execute

```powershell
npm ci
npm start
```

- `npm run dist` cria um instalador por usuário na pasta `dist`.
- `npm test` executa os testes de lógica e integração. Alguns dependem de uma sessão interativa do Windows e das permissões locais.
- `npm run test:desktop` testa o renderer e o preload no Electron com dados simulados. As capturas ficam em `local/pulse-test`. O teste não registra uma AppBar nem controla a mídia do computador.

## Créditos

Projeto independente baseado no [Islet de goprocker](https://github.com/goprocker/Islet), sob a [licença MIT](LICENSE). Sem vínculo com a Apple.
