// Formatting is shared with the tests so a completed window is never shown as 0% used.
function aiRemaining(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.ceil(ms / 60000), hours = Math.floor(minutes / 60);
  if (hours >= 24) return [Math.floor(hours / 24) + "d", hours % 24 && hours % 24 + "h"].filter(Boolean).join(" ");
  return [hours && hours + "h", minutes % 60 && minutes % 60 + "min"].filter(Boolean).join(" ");
}
function aiWindow(w, now) {
  if (!w || !Number.isFinite(w.pct)) return null;
  if (w.resetsAt && w.resetsAt <= now) return { expired:true };
  const used = Math.max(0, Math.min(100, w.pct));
  return { used, left:100 - used, reset:w.resetsAt || null };
}
function aiChart(providers, now) {
  const date = new Date(now);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate() - 6);
  return Array.from({length:7}, () => {
    const start = +date, counts = providers.map(p => p?.days?.find(d => d.start === start)?.tokens || 0);
    date.setDate(date.getDate() + 1);
    return { start, counts, sum:counts.reduce((sum, n) => sum + n, 0) };
  });
}
if (typeof module !== "undefined") module.exports = { aiRemaining, aiWindow, aiChart };

function createAgentsPanel(getSessions, closeClassic) {
  const view = $("aiView"), body = $("aiBody"), badge = $("barAi"), bridge = window.bridge;
  const tabs = [...$("aiTabs").children];
  let providers = ["codex"];
  const names = { claude:"Claude Code", codex:"Codex" };
  const statuses = { working:"Em execução", waiting:"Aguardando você", done:"Concluído" };
  const clock = t => new Date(t).toLocaleTimeString("pt-BR", { hour:"2-digit", minute:"2-digit" });
  const date = t => new Date(t).toLocaleDateString("pt-BR", { day:"2-digit", month:"2-digit" });
  const number = n => n.toLocaleString("pt-BR");
  const compact = n => n >= 1000 ? (n / (n >= 1e6 ? 1e6 : 1e3)).toLocaleString("pt-BR", { maximumFractionDigits:1 }) + (n >= 1e6 ? " mi" : " mil") : number(n);
  const age = t => !t ? "" : Date.now() - t < 60000 ? "agora" : "há " + aiRemaining(Math.floor((Date.now() - t) / 60000) * 60000);
  const text = (s, className = "") => el("span", { textContent:s, className });
  const box = (className, ...children) => el("div", { className }, ...children);
  const button = (label, onclick, className = "aiLink") => el("button", { textContent:label, onclick, className });
  const name = key => box("aiName ai-" + key, el("i"), text(names[key]));
  const note = s => text(s, "aiNote");
  const amount = n => el("span", { textContent:compact(n), title:number(n) + " tokens" });
  let report, selected = 0, day = null, open = false, host, timer, seq = 0, busy = false, error = false;
  const go = i => { selected = i; render(); body.scrollTop = 0; };
  const insights = createCodexViews({ box, text, note, button, amount, compact, number, date, go, refresh:() => go(selected) });
  const settings = () => { $("aiClose").click(); bridge.openSettings("agents"); };
  const activeSessions = () => getSessions().filter(s => providers.includes(s.agent || "claude"));
  const agentNames = () => providers.map(key => names[key]).join(" e do ");
  function forecastLine(key, w, prediction) {
    const now = Date.now();
    if (!w || !w.resetsAt || w.resetsAt <= now || report.quotaPrefs?.codexForecast === false) return null;
    const title = key === "week" ? "Previsão semanal" : "Previsão de 5 horas";
    const wrap = box("aiForecast");
    const head = box("aiHeading", text(title));
    let detail;
    if (w.pct >= 100) {
      head.append(text("Limite atingido", "aiDue"));
      wrap.dataset.kind = "before";
    } else if (!prediction || prediction.status === "learning") {
      detail = "Ainda há poucas variações de uso para estimar o horário.";
    } else if (prediction.status === "stale" || prediction.freshUntil <= now || prediction.at <= now) {
      detail = "Aguardando uma leitura recente do Codex.";
    } else {
      const { at, span, change, early, status } = prediction;
      const before = status === "before";
      const when = (date(at) === date(now) ? "hoje" : date(at)) + " às " + clock(at);
      wrap.dataset.kind = status;
      head.append(text(before ? "100% " + when : "Renova antes dos 100%", "aiDue"));
      detail = (early ? "Estimativa inicial" : "Ritmo observado") + " · +" + change + " pontos em " + aiRemaining(span);
      wrap.title = "O uso aumentou " + change + " pontos percentuais em " + aiRemaining(span) +
        ". A projeção considera que esse ritmo se mantenha até a renovação.";
    }
    wrap.append(head);
    if (detail) wrap.append(note(detail));
    return wrap;
  }
  function quota(label, data, prefs) {
    const w = aiWindow(data, Date.now());
    const line = box("aiQuota", text(label));
    if (!w || w.expired) {
      line.append(note(w ? "Período encerrado · aguardando leitura" : "Sem leitura do plano"));
      return line;
    }
    const fill = el("i");
    fill.style.width = w.used + "%";
    const bar = box("aiTrack", fill);
    const high = prefs?.codexCritical ?? 90, mid = prefs?.codexWarning ?? 75;
    bar.dataset.level = high && w.used >= high ? "high" : mid && w.used >= mid ? "mid" : "normal";
    const reset = w.reset ? date(w.reset) + " às " + clock(w.reset) : "";
    const subtitle = text(w.reset ? "Renova em " + aiRemaining(w.reset - Date.now()) : "Sem previsão", "aiReset");
    subtitle.title = reset ? "Renovação em " + reset : "";
    line.append(box("aiMeter", bar, subtitle), box("aiPercent", text(w.left + "% livre"), note(w.used + "% usado")));
    return line;
  }
  function overview() {
    const cards = [];
    for (const key of providers) {
      const data = report?.[key], plan = data?.plan, week = data?.week;
      const header = box("aiHeading", name(key));
      const source = note(plan ? (key === "codex" ? "Log local" : "Plano") + (plan.at ? " · " + age(plan.at) : "")
        : week?.samples ? "Contagem local" : "Sem leitura");
      if (plan?.at) source.title = "Última leitura em " + date(plan.at) + " às " + clock(plan.at);
      header.append(source);
      const card = box("aiCard ai-" + key, header);
      if (plan?.session || plan?.week) {
        const prefs = key === "codex" ? report.quotaPrefs : null;
        card.append(quota("5 horas", plan.session,prefs), quota("Semanal", plan.week,prefs));
        if (key === "codex") {
          for (const windowKey of ["session", "week"]) {
            const line = forecastLine(windowKey, plan[windowKey], data.forecast?.[windowKey]);
            if (line) card.append(line);
          }
        }
      } else if (week?.samples) {
        const local = box("aiLocal");
        for (const [title, period] of [["Últimas 5h", data.session], ["Últimos 7 dias", week]]) {
          local.append(box("aiStat", note(title), text(compact(period.tokens) + " tokens")));
        }
        card.append(local, note("Limite do plano indisponível. Valores dos registros locais."));
      } else {
        card.append(note(!data ? "Falha ao consultar os registros locais." :
          "Nenhum uso encontrado nos últimos 7 dias. Use o " + names[key] + " neste PC e atualize o painel."));
      }
      cards.push(card);
    }
    const active = activeSessions().filter(s => s.status === "working").length;
    const waiting = activeSessions().filter(s => s.status === "waiting").length;
    const pulse = button(waiting ? waiting + " aguardando você  ›" : active ? active + " em execução  ›" : "Ver sessões  ›", () => go(4));
    const today = aiChart(providers.map(k => report?.[k]), Date.now()).at(-1);
    const label = today.sum ? compact(today.sum) + " tokens hoje" : "Consumo local";
    cards.push(box("aiFooter", button(label + "  ›", () => go(1)), pulse));
    return cards;
  }
  function history() {
    const stats = providers.map(k => report?.[k]);
    const series = aiChart(stats, Date.now());
    if (!series.some(d => d.sum) && !stats.some(p => p?.week?.samples)) {
      return [empty("Sem consumo registrado", "O gráfico usa os registros locais do " + agentNames() + ". Os limites do plano não informam quantos tokens foram usados.")];
    }
    const max = Math.max(1, ...series.map(d => d.sum));
    const bars = box("aiBars");
    for (const d of series) {
      const b = button("", () => { day = day === d.start ? null : d.start; render(); }, "aiDay");
      b.title = [date(d.start), ...providers.map((key,i) => names[key] + " " + number(d.counts[i]))].join(" · ");
      b.setAttribute("aria-label", b.title);
      b.setAttribute("aria-pressed", String(day === d.start));
      const col = box("aiStack");
      d.counts.forEach((n,i) => {
        const part = el("i", { className:"ai-" + providers[i] });
        part.style.height = (100 * n / max) + "%";
        col.append(part);
      });
      b.append(col, text(d === series.at(-1) ? "Hoje" : date(d.start))); bars.append(b);
    }
    const items = stats.map(s => day ? s?.days?.find(d => d.start === day) : s?.days?.reduce((a,d) => {
      for (const k of ["tokens", "cached", "output", "input", "samples"]) a[k] += d[k];
      return a;
    }, { tokens:0, cached:0, output:0, input:0, samples:0 }));
    const sum = items.reduce((n,item) => n + (item?.tokens || 0), 0);
    const title = box("aiHeading", text(compact(sum) + " tokens", "aiTotal"),
      day ? button("Ver 7 dias", () => { day = null; render(); }) : note("Últimos 7 dias"));
    const table = box("aiBreakdown", box("aiRow aiCaption", text(day ? date(day) : "Agente"), ...["Entrada", "Saída", "Cache"].map(x => text(x))));
    items.forEach((item,i) => {
      const row = box("aiRow", name(providers[i]));
      for (const k of ["input","output","cached"]) row.append(item?.samples ? amount(item[k]) : note("—"));
      table.append(row);
    });
    const models = stats.map((s,i) => s?.model ? names[providers[i]] + " · " + s.model : "").filter(Boolean);
    return [box("aiCard", title, bars), table,
      ...(!day && models.length ? [note((models.length === 1 ? "Último modelo registrado — " : "Últimos modelos registrados — ") + models.join("  /  "))] : []),
      box("aiFooter",note("Entrada e saída sem leituras de cache."),button("Ver por projeto  ›",()=>insights.fromDay(day)))];
  }
  function empty(title, sub) {
    return box("aiEmpty", text(title, "aiTotal"), note(sub), button("Ajustes da barra…", settings));
  }
  function sessionCards() {
    const list = activeSessions().sort((a, b) => (b.status === "waiting") - (a.status === "waiting"));
    const link = report?.bridgeError ? "Verifique a conexão" : report?.connected ? "Integração ativa" : "Integração desativada";
    const header = box("aiHeading", note("Projetos recentes · 30 min"), button(link + "  ›", settings));
    const hint = note("Até 5 projetos com atividade nos últimos 30 minutos. Os que precisam da sua aprovação aparecem primeiro. Clique no projeto para abrir a pasta.");
    if (!list.length) return [header, hint, empty("Nenhuma sessão recente", "Abra um projeto no " + providers.map(k => names[k]).join(" ou no ") + ". Para acompanhar o status em tempo real, confira a integração nos ajustes.")];
    return [header, hint, ...list.map(s => {
      const key = s.agent === "codex" ? "codex" : "claude";
      const state = text(statuses[s.status] || "Recente", "aiState");
      state.dataset.status = s.status;
      const card = box("aiCard aiSession ai-" + key, box("aiHeading", name(key), state, note(age(s.time))));
      const project = s.cwd ? button(s.project + "  ↗", () => bridge.openProject(s.cwd), "aiProject") : text(s.project);
      if (s.cwd) project.title = "Abrir pasta do projeto";
      card.append(project);
      if (s.context) {
        const c = s.context;
        const windowText = note("Contexto estimado · " + c.pct + "% · " + compact(c.tokens) + " de " + compact(c.limit));
        card.append(box("aiHeading", windowText, text(c.model, "aiModel")));
      }
      for (const a of (s.actions || []).slice(0,3)) {
        const line = text(a.action, "aiAction");
        line.title = a.action;
        card.append(box("aiEvent", note(clock(a.time || s.time)), line));
      }
      return card;
    })];
  }
  function render() {
    if (!open) return;
    tabs.forEach((tab,i) => {
      tab.setAttribute("aria-selected", String(selected === i));
      tab.tabIndex = selected === i ? 0 : -1;
    });
    body.setAttribute("aria-labelledby", tabs[selected].id);
    const offset = body.scrollTop;
    const focus = body.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") : null;
    const checked = report?.checked;
    $("aiChecked").textContent = error ? "Falha ao atualizar" : busy ? "Atualizando…" : checked ? "Consulta às " + clock(checked) : "";
    $("aiRefresh").disabled = busy;
    const pages = [overview, history, () => insights.projectView(report.codex?.projects), () => insights.modelView(report.codex?.projects), sessionCards];
    const children = !report && selected !== 4 ?
      [error ? empty("Dados indisponíveis", "Tente atualizar o painel novamente.") : note("Lendo dados de uso…")] : pages[selected]();
    if (report && selected !== 4 && providers.some(k => !report[k] || report[k].partial)) {
      children.push(note("Histórico parcial. Alguns registros não puderam ser incluídos."));
    }
    body.replaceChildren(...children);
    body.scrollTop = offset;
    if (focus) [...body.querySelectorAll("[aria-label]")].find(b => b.getAttribute("aria-label") === focus)?.focus({ preventScroll:true });
  }
  function activity(redraw = true) {
    const sessions = activeSessions();
    $("aiN").textContent = sessions.length || "";
    const waiting = sessions.some(s => s.status === "waiting");
    badge.classList.toggle("aiWaiting", waiting);
    badge.title = waiting ? "Agentes de IA · Aguardando você" : "Agentes de IA";
    badge.setAttribute("aria-label", badge.title);
    if (redraw && (selected === 0 || selected === 4)) render();
  }
  async function refresh(localOnly) {
    if (busy || !open) return;
    busy = true; error = false;
    const id = ++seq;
    render();
    const next = await bridge.aiLimits(localOnly).catch(() => null);
    if (id !== seq || !open) return;
    busy = false; error = !next;
    if (next) {
      report = next;
      providers = next.claudeEnabled ? ["claude", "codex"] : ["codex"];
      activity(false);
      if (day && !next.claude?.days?.some(d => d.start === day) && !next.codex?.days?.some(d => d.start === day)) day = null;
    }
    render();
  }
  function show(popup, dismiss) {
    open = true; day = null; insights.reset();
    if (popup) {
      host = popup;
      host.classList.add("aiFly");
      host.setAttribute("role", "dialog");
      host.setAttribute("aria-label", "Agentes de IA");
      host.append(view);
    }
    $("aiClose").onclick = dismiss || closeClassic;
    refresh(false);
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) refresh(true); }, 60000);
  }
  function close() {
    open = false; seq++; busy = false;
    clearInterval(timer);
    body.replaceChildren();
    if (host) {
      $("aiPanel").append(view);
      host.removeAttribute("role");
      host.setAttribute("aria-label", "Menu da barra");
      host.classList.remove("aiFly");
      host = null;
    }
  }
  tabs.forEach((tab,i) => {
    tab.onclick = () => go(i);
    tab.onkeydown = e => {
      const dir = { ArrowLeft:-1, ArrowRight:1 }[e.key];
      if (!dir) return;
      e.preventDefault(); go((i + dir + tabs.length) % tabs.length); tabs[selected].focus();
    };
  });
  $("aiRefresh").onclick = () => refresh(false);
  $("aiSettings").onclick = settings;
  bridge.onClaude(() => activity());
  bridge.onAiChanged(claudeEnabled => {
    seq++; busy = false; error = false;
    report = null;
    providers = claudeEnabled ? ["claude", "codex"] : ["codex"];
    activity(false);
    if (open) refresh(false);
  });
  return { open:show, close, overview:() => go(0) };
}
