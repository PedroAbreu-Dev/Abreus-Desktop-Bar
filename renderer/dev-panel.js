// A single Dev view moves between the macOS-style menu bar and the classic dock.
function createDevPanel(session, closeClassic) {
  const view = $("devTools"), content = $("devContent"), home = $("devPanel");
  const tabs = [...$("devTabs").children], bridge = window.bridge;
  const icons = {
    git: "M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 1 0 0-6Zm0 0c0-6 12 0 12-7m0-6a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z",
    folder: "M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18",
    copy: "M8 8h12v13H8zM15 5V3H3v13h2",
    clip: "M9 5H5v16h14V5h-4M9 3h6v4H9zm0 9h6m-6 4h4",
    check: "m5 12 4 4L19 6",
    ports: "M3 4h18v11H3ZM8 20h8m-4-5v5m-5-9 2-2-2-2m5 4h4",
    snips: "M5 3h14v18l-7-5-7 5Z",
  };
  function icon(key) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", icons[key]); svg.append(path);
    return svg;
  }
  const node = (tag, text, className = "") => el(tag, { textContent:text, className });
  const button = (text, onclick, className = "", title = text) => {
    const b = el("button", { textContent:text, onclick, className, title });
    if (!text) b.setAttribute("aria-label", title);
    return b;
  };
  const box = (className, ...kids) => el("div", { className }, ...kids);
  const heading = (...kids) => box("devHead", ...kids);
  const empty = (key, title, detail, ...kids) => box("devEmpty", box("devBadge", icon(key)),
    node("strong", title), node("span", detail), ...kids);
  const list = (...rows) => el("ul", { className:"devRows" }, ...rows);
  const truncate = (text, kind) => el("span", { title:text, textContent:text, className:kind });
  let active = false, picking = false, host, request = 0, noticeTimer, pending = null;
  let tab = "git";
  try { tab = localStorage.getItem("devTab") || tab; } catch {}
  if (!tabs.some(b => b.dataset.tab === tab)) tab = "git";
  function message(text) {
    clearTimeout(noticeTimer);
    $("devMessage").textContent = text;
    if (text) noticeTimer = setTimeout(() => message(""), 3300);
  }
  async function copy(text) {
    const ok = await bridge.devCopy(text).catch(() => false);
    if (active) message(ok ? "Copiado" : "Falha ao copiar");
  }
  function filter(placeholder, apply) {
    const input = el("input", { type:"search", placeholder, autocomplete:"off", spellcheck:false });
    input.setAttribute("aria-label", placeholder);
    input.oninput = () => apply(input.value.trim().toLowerCase());
    return input;
  }
  async function git(id, action) {
    const result = await bridge.devGit(session(), action);
    if (id !== request || result.cancelled) return;
    if (result.error === "invalid") return message("Escolha uma pasta com Git");
    const g = result.project;
    const choose = button(g ? "Trocar pasta" : "Escolher pasta", () => load("choose"), g ? "subtle" : "primary");
    choose.prepend(icon("folder"));
    const auto = button("Automático", () => load("auto"), "subtle", "Voltar ao projeto da sessão ativa");
    if (!g) {
      const error = result.error === "unavailable";
      content.replaceChildren(empty("git", error ? "Repositório indisponível" : "Escolha um repositório",
        error ? "Confira a pasta e se o Git está instalado." : "Veja a branch e os arquivos alterados do seu projeto.",
        box("devActions", choose, ...(result.manual ? [auto] : []))));
      return;
    }
    const head = heading(truncate(g.repo, "devProjectName"), ...(result.manual ? [auto] : []), choose);
    head.firstChild.title = g.cwd;
    const branch = button("", () => copy(g.branch), "branch", "Copiar nome da branch");
    branch.append(icon("git"), truncate(g.branch, "path"));
    const sync = [g.ahead && "↑ " + g.ahead, g.behind && "↓ " + g.behind].filter(Boolean).join("   ");
    const status = node("span", sync || (g.tracked ? "Em dia" : "Sem rastreamento"), "summary");
    status.title = "Comparação com a última referência local da branch remota";
    const count = g.files.length;
    const summary = box("devBranch", branch, status);
    if (!count) {
      content.replaceChildren(head, summary, empty("check", "Sem alterações locais", "A pasta de trabalho está limpa."));
      return;
    }
    const codes = { M:"Modificado", A:"Adicionado", D:"Excluído", R:"Renomeado", U:"Conflito", "?":"Novo" };
    const files = list();
    let limit = 0;
    function more() {
      const start = limit;
      limit += 60;
      for (const f of g.files.slice(start, limit)) {
        const badge = node("i", f.code, "code code" + (f.code === "?" ? "N" : f.code));
        badge.title = codes[f.code] || "Alterado";
        const item = button("", () => copy(f.file), "file", "Copiar caminho relativo de " + f.file);
        item.append(badge, truncate(f.file, "path"), icon("copy"));
        files.append(el("li", {}, item));
      }
      if (limit < count) {
        const next = button("Mostrar mais", () => { next.remove(); more(); }, "subtle");
        files.append(next);
      }
    }
    more();
    content.replaceChildren(head, summary, node("span", count === 1 ? "1 arquivo alterado" : count + " arquivos alterados", "devCaption"), files);
  }
  async function ports(id) {
    const rows = await bridge.devPorts();
    if (id !== request) return;
    if (!rows?.length) {
      content.replaceChildren(empty("ports", rows ? "Nenhuma porta ativa" : "Consulta indisponível",
        rows ? "Inicie um servidor local e atualize a lista." : "Tente atualizar a lista novamente."));
      return;
    }
    const ul = list();
    function show(q) {
      const entries = rows.filter(p => (p.port + " " + p.name + " " + p.pid).toLowerCase().includes(q));
      ul.replaceChildren(...entries.map(p => {
        const url = "http://localhost:" + p.port;
        const link = button(":" + p.port, () => copy(url), "port", "Copiar " + url);
        const name = p.name.replace(/\.exe$/i, "") || "Processo";
        const desc = box("devDesc", truncate(name, "devName"), node("span", "PID " + p.pid));
        const open = button("Abrir", () => bridge.devOpenPort(p.port), "subtle", "Abrir " + url);
        const row = el("li", { className:"portRow" }, link, desc, open);
        if (!p.name) return row;
        const cancel = button("Cancelar", () => row.replaceChildren(link, desc, open, stop), "subtle");
        const yes = button("Encerrar", async () => {
          yes.disabled = cancel.disabled = true;
          const ok = await bridge.devKill(p.pid, p.port).catch(() => false);
          if (id !== request) return;
          await load();
          if (!ok && active) message("Não foi possível encerrar");
        }, "danger");
        const stop = button("Parar", () => {
          const prompt = node("span", "Encerrar " + p.name + " (PID " + p.pid + ") e subprocessos?", "confirm");
          row.replaceChildren(prompt, cancel, yes);
        }, "danger");
        row.append(stop);
        return row;
      }));
      if (!entries.length) ul.append(node("li", "Nenhuma porta encontrada.", "devCaption"));
    }
    show("");
    content.replaceChildren(heading(filter("Buscar porta, processo ou PID", show), node("span", rows.length + (rows.length === 1 ? " porta" : " portas"), "summary")), ul);
  }
  async function snippets(id) {
    const items = pending || await bridge.snippetsGet();
    if (id !== request) return;
    const ul = list();
    async function save(task, fallback) {
      if (content.inert) return;
      content.inert = true;
      try {
        const response = await task();
        if (response.message) return message(response.message);
        pending = response.ok ? null : (response.value || fallback);
        if (id === request) await load();
      } catch { if (id === request) message("Não foi possível salvar"); }
      finally { content.inert = false; }
    }
    const store = next => save(() => bridge.snippetsSave(next), next);
    function show(q) {
      const matches = [];
      items.forEach((sn, i) => {
        if (!(sn.name + " " + sn.text).toLowerCase().includes(q)) return;
        const item = button("", () => copy(sn.text), "snippet", "Copiar " + sn.name);
        item.append(truncate(sn.name, "devName"), truncate(sn.text, "path"), icon("copy"));
        const row = el("li", {}, item);
        const del = button("×", () => {
          const cancel = button("Cancelar", () => row.replaceChildren(item, del), "subtle");
          row.replaceChildren(truncate("Remover " + sn.name + "?", "devName"), cancel,
            button("Remover", () => store(items.filter((_, j) => j !== i)), "danger"));
        }, "remove", "Remover trecho");
        row.append(del); matches.push(row);
      });
      ul.replaceChildren(...matches);
      if (!matches.length) ul.append(node("li", q ? "Nenhum trecho encontrado." : "Copie um trecho e clique em Salvar cópia.", "devCaption"));
    }
    show("");
    const add = button("+ Salvar cópia", () => save(() => bridge.snippetFromClipboard()), "subtle", "Salvar texto da área de transferência");
    const retry = button("Tentar salvar de novo", () => store(pending), "danger");
    content.replaceChildren(heading(filter("Buscar snippets", show), pending ? retry : add), ul);
    if (pending) message("Alterações não salvas");
  }
  async function decode(id, action) {
    const read = button("Ler área de transferência", () => load("decode"), "primary");
    if (action !== "decode") {
      content.replaceChildren(empty("clip", "Decodificar texto", "JSON, JWT, Base64, URL ou data. O conteúdo é processado localmente.", read));
      return;
    }
    const data = await bridge.devDecode();
    if (id !== request) return;
    if (!data) {
      content.replaceChildren(empty("clip", "Formato não reconhecido", "Copie outro texto e tente novamente.", read));
      return;
    }
    const label = { "URL-decoded":"URL", Date:"Data" }[data.title] || data.title;
    const text = node("pre", data.text, "decoded");
    content.replaceChildren(heading(truncate(label, "devProjectName"), button("Ler de novo", () => load("decode"), "subtle"),
      button("Copiar", () => copy(data.text), "subtle")), text);
  }
  const pages = { git, ports, snips: snippets, clip: decode };
  async function load(action) {
    if (!active || picking) return;
    const id = ++request;
    message("");
    picking = action === "choose";
    if (!picking && action !== "decode") content.replaceChildren(node("span", "Carregando…", "devCaption"));
    const reload = $("devRefresh");
    reload.hidden = tab === "clip"; reload.disabled = true;
    try { await pages[tab](id, action); }
    catch {
      if (id === request) content.replaceChildren(empty("ports", "Não foi possível carregar", "Tente novamente em instantes.", button("Atualizar", () => load(), "primary")));
    } finally {
      if (action === "choose") picking = false;
      if (id === request) reload.disabled = false;
    }
  }
  function select(name) {
    if (picking) return;
    tab = name;
    for (const b of tabs) {
      const selected = b.dataset.tab === tab;
      b.setAttribute("aria-selected", String(selected));
      b.tabIndex = selected ? 0 : -1;
      if (selected) content.setAttribute("aria-labelledby", b.id);
    }
    try { localStorage.setItem("devTab", tab); } catch {}
    load();
  }
  tabs.forEach((b, i) => {
    b.id = "devTab-" + b.dataset.tab;
    b.setAttribute("aria-controls", content.id);
    b.onclick = () => select(b.dataset.tab);
    b.onkeydown = e => {
      const dir = { ArrowLeft:-1, ArrowRight:1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      const next = tabs[(i + dir + tabs.length) % tabs.length];
      next.focus(); next.click();
    };
  });
  $("devRefresh").onclick = () => load();
  function open(popup, dismiss) {
    active = true;
    if (popup) {
      host = popup;
      host.classList.add("devFly");
      host.setAttribute("role", "dialog");
      host.setAttribute("aria-label", "Desenvolvimento");
      host.append(view);
    }
    $("devClose").onclick = dismiss || closeClassic;
    select(tab);
  }
  function close() {
    active = false; request++;
    message("");
    content.replaceChildren();
    if (!host) return;
    home.append(view);
    host.classList.remove("devFly");
    host.removeAttribute("role");
    host.setAttribute("aria-label", "Menu da barra");
    host = null;
  }
  return { open, close, picking: () => picking };
}
