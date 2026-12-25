# Abreus Desktop Bar

Uma barra de menus para Windows com um recorte preto integrado ao topo da tela. No centro, o recorte se expande para mostrar o player e o relógio. Se houver um temporizador ativo na bandeja do Windows, o recorte também exibe o tempo restante. Os menus e os controles continuam acessíveis nas laterais.

![Barra escura em um desktop com o player aberto](docs/desktop-bar.jpg)

![Barra clara em um notebook com música e temporizador](docs/notebook-bar.jpg)

As capturas mostram a interface do aplicativo em um teste com dados simulados.

## Primeira abertura

Feche o Islet ou o Pulse pelo menu da bandeja (**Quit**) para liberar os atalhos. Abra **Abreus Desktop Bar**, escolha as integrações desejadas e clique em **Iniciar a barra**. O aplicativo salva as preferências em `%APPDATA%\Abreus Desktop Bar`.

- **Menu A** abre os ajustes, informações do sistema, busca e opções de monitor. O nome ao lado identifica o aplicativo em foco. Os menus são da própria barra.
- **Recorte central** mostra os controles de mídia quando há reprodução e atalhos para notas, arquivos e controles quando está em repouso. Expanda com um clique ou mantenha o ponteiro sobre o recorte. Use Esc para recolher.
- **Indicadores** dão acesso à Central de Controle, ao volume e à busca. Clique na data para consultar o calendário.
- **Ctrl + Alt + N** alterna entre expandir, ocultar e mostrar. **Ctrl + Alt + M** move a barra para o próximo monitor.

## Agentes de IA

No formato **MacBook**, clique no robô à esquerda de `</>` ou abra **Ferramentas → Agentes de IA**. O ponto laranja indica que uma sessão está esperando sua resposta.

O Codex é o agente padrão. Para usar também o Claude, clique nos seletores ao lado de atualizar e ative **Ajustes → Agentes de IA → Incluir Claude Code**. Perfis que já tinham os dois agentes conectados mantêm essa escolha até você alterá-la. Ao desligar o Claude, a barra deixa de consultar seu plano, seu histórico e suas atualizações. Se a integração de sessões estiver ligada, a barra remove apenas os próprios hooks do Claude e mantém o Codex conectado.

**Visão geral** mostra os limites de cinco horas e da semana quando disponíveis. A barra representa a parcela usada. Passe o mouse sobre a contagem regressiva para ver o dia e a hora da renovação. Os percentuais vêm da consulta do Claude Code ou do último registro de limites do Codex. Uma leitura ausente ou vencida aparece sinalizada.

![Painel padrão apenas com o Codex e dados simulados](docs/ai-codex.jpg)

![Painel com o Claude Code ativado e dados simulados](docs/ai-overview.jpg)

### Previsão e avisos do Codex

A **Visão geral** estima quando o Codex chegará a 100% se o ritmo observado continuar. A conta usa o aumento percentual registrado no mesmo período, incluindo o tempo entre as leituras. Se a renovação vier primeiro, o painel informa isso. A projeção é preliminar durante a primeira hora de observação do limite de cinco horas e durante o primeiro dia do semanal.

Para estimar, a barra precisa de pelo menos três leituras e um aumento de dois pontos percentuais. O intervalo mínimo é de 15 minutos no limite de cinco horas e duas horas no semanal. Sem registro recente ou sem horário de renovação, o painel aguarda novos dados. Alguns planos só informam o limite semanal.

Em **Ajustes → Agentes de IA**, você pode ocultar a previsão, escolher os períodos monitorados, ajustar ou desligar cada faixa e ativar o aviso de renovação. **Testar aviso** mostra um exemplo sem alterar o histórico.

![Exemplo simulado de aviso crítico no notch](docs/codex-alert.jpg)

Por padrão, o notch avisa em **80%**, **95%** e na **renovação**. Clique no aviso para abrir a visão geral. Se uma leitura passar pelas duas faixas de uma vez, aparece apenas o aviso mais alto. No horário de renovação, a barra distingue o fim do período da confirmação de um novo saldo. Os avisos respeitam o Foco e o Não Perturbe.

Com a barra em execução, o monitor verifica os registros locais alterados a cada 30 segundos, mesmo com o painel fechado. As leituras dependem dos dados gravados pelo Codex neste computador. O arquivo local `codex-alerts.json` guarda percentuais, horários e marcas dos avisos para evitar repetições após reiniciar a barra.

**Consumo** compara os sete dias do calendário local, incluindo hoje. Clique em um dia para ver os detalhes e em **Ver 7 dias** para voltar. O total soma entrada e saída, incluindo gravações de cache. As leituras de cache aparecem em uma coluna separada. O histórico reflete apenas os registros disponíveis neste computador e pode ser parcial. Ele não permite calcular o valor da fatura nem quantas mensagens ainda cabem no plano.

A primeira leitura pode levar alguns segundos. A barra processa os arquivos em segundo plano e mantém os contadores em memória para as próximas consultas. Enquanto o painel estiver aberto, os dados locais são atualizados a cada minuto. Use o botão de atualizar para consultar novamente os limites disponíveis.

![Histórico diário e detalhamento por agente com dados simulados](docs/ai-usage.jpg)

### Projetos e modelos do Codex

Em **Projetos**, escolha **Hoje**, **7 dias** ou **30 dias** e alterne entre tokens e US$ para ordenar os projetos. Cada barra mostra a participação no total do período. Para investigar um pico, selecione o dia em **Consumo** e clique em **Ver por projeto**.

A barra usa a pasta de trabalho registrada pelo Codex. Ela agrupa pastas diferentes quando os registros indicam o mesmo repositório Git e distingue pastas homônimas de projetos diferentes. Sem identificação, o uso aparece em **Sem projeto**. A análise é local e independe da integração de sessões.

![Ranking por projeto com dados simulados](docs/ai-projects.jpg)

Clique em um projeto para abrir **Modelos** com o filtro aplicado. O **×** ao lado do nome volta à comparação de todos os projetos.

- **Custo por entrega** compara o custo médio, os tokens por pedido, o número de pedidos concluídos e o tempo mediano. Cada pedido principal concluído conta uma vez, na data de conclusão. O custo inclui os agentes auxiliares vinculados ao pedido. A complexidade dos pedidos varia e a conclusão registrada pelo Codex não garante a qualidade do resultado.
- **Uso por modelo** atribui o consumo ao modelo que executou cada etapa, no dia da execução. Inclui revisões automáticas, pedidos em andamento e pedidos interrompidos. Por isso, os totais podem diferir dos custos de entregas concluídas.

![Comparação entre modelos com dados simulados](docs/ai-models.jpg)

Os valores em dólar estimam o equivalente em tokens pelos [preços Standard da API](https://developers.openai.com/api/docs/pricing/) consultados em 25/12/2026. Eles não representam a cobrança da assinatura nem a porcentagem dos limites do Codex. A estimativa considera entrada, saída, leitura de cache, gravações de 30 minutos quando identificadas e a tarifa de contexto longo acima de 272 mil tokens de entrada por chamada. A barra indica valores parciais com **\*** e usa **—** quando não há tarifa conhecida. Os tokens sem preço continuam no histórico.

### Sessões

**Sessões** mostra até cinco projetos com atividade nos últimos 30 minutos quando a integração está ligada. Pedidos de aprovação aparecem primeiro. Cada cartão mostra o estado do agente e até três ações recentes. Clique no nome de um projeto para abrir a pasta, quando disponível.

![Projetos e sessões simuladas com um pedido de atenção](docs/ai-sessions.jpg)

## Dev

No formato **MacBook**, abra o ícone `</>` à esquerda da lupa ou use **Ferramentas → Desenvolvimento**. O painel lembra a última aba. Clique fora dele ou pressione Esc para fechar.

![Painel Dev com o Git aberto e dados de exemplo](docs/dev-git.jpg)

- **Git** mostra a branch e os arquivos alterados. Clique na branch ou no caminho de um arquivo para copiar. Use **Escolher pasta** para fixar um projeto local, inclusive por uma subpasta. O aplicativo guarda a raiz em `dev-project.json` no perfil local. **Automático** volta a seguir a sessão ativa. A comparação com a branch remota usa os dados já disponíveis no Git local.
- **Portas** permite filtrar os servidores por porta, processo ou PID. Clique no número para copiar a URL local. **Parar** pede confirmação para encerrar o processo e seus subprocessos.
- **Snippets** permite pesquisar e copiar trechos salvos. Para guardar um novo trecho, copie o texto e clique em **Salvar cópia**.
- **Decodificar** lê o texto somente quando você pede e permite copiar o resultado. Reconhece JSON, JWT, Base64, URLs codificadas e datas. O painel limpa o resultado ao trocar de aba ou fechar.

## Central de Controle

No formato **MacBook**, clique no ícone de dois seletores ao lado do relógio ou em **A → Central de Controle**. O painel abre à direita. Para fechar, clique fora ou pressione Esc.

![Central de Controle em um desktop com Ethernet](docs/central-de-controle.jpg)

- **Rede** mostra a conexão disponível. Com Wi-Fi ou Bluetooth compatível, clique no ícone para ligar ou desligar e no nome para abrir as configurações do Windows.
- **Foco** pausa as notificações da barra. **Aparência** alterna entre os temas claro e escuro da barra.
- **Som** controla o volume do Windows. Clique no alto-falante para silenciar e na seta para ajustar o volume por aplicativo. O player aparece quando há uma sessão de mídia.
- **Tela** ajusta o brilho nos notebooks compatíveis. Clique na porcentagem da bateria para abrir os ajustes de energia.

![Central de Controle em um notebook com tela e bateria](docs/central-notebook.jpg)

## Desktop e notebook

O modo automático lê o tipo de gabinete e a categoria do computador informados pelo Windows. Se esses dados estiverem ausentes, verifica a presença de bateria. Quando o Windows não consegue identificar o equipamento, a barra usa uma apresentação neutra. Em **A → Ajustes da barra → Aparência → Tipo de computador**, é possível fixar o modo manualmente.

No desktop, o indicador exibe o uso da CPU. No notebook, a barra exibe a carga quando houver uma bateria reconhecida e oferece o controle de brilho quando o Windows consegue ler o nível da tela. A escolha entre aparência clara e escura é independente do tipo de computador.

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
