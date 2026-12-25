// The desktop menus operate this app. The active Windows application is only a label.
function foregroundName(proc) {
  const name = String(proc || "").replace(/\.exe$/i, "").toLowerCase();
  const names = { chrome: "Google Chrome", firefox: "Firefox", explorer: "Explorador", code: "Visual Studio Code",
    studio64: "Android Studio", msedge: "Microsoft Edge", windowsterminal: "Terminal", powershell: "PowerShell",
    winword: "Word", slack: "Slack", electron: "Abreus", "abreus desktop bar": "Abreus", codex: "Codex",
    applicationframehost: "Windows", "": "Desktop" };
  return Object.hasOwn(names, name) ? names[name] : name[0].toUpperCase() + name.slice(1);
}

function calendarGrid(year, month) {
  const first = new Date(year, month, 1), last = new Date(year, month + 1, 0);
  return [...Array(first.getDay()).fill(null), ...Array.from({ length: last.getDate() }, (_, i) => i + 1)];
}

if (typeof module !== "undefined") module.exports = { foregroundName, calendarGrid };

function bindDesktop() {
  const root = document.documentElement, bar = $("desktopBar"), popup = $("barPopup");
  let info = {}, trigger = null, month = new Date(), clockKey = "";
  const center = createControlCenter(popup, () => info, close);
  const networkLabels = { wifi: "Wi-Fi", wired: "Rede com fio", offline: "Sem conexão", unknown: "Rede" };
  const deviceName = () => ({ desktop: "Desktop", notebook: "Notebook" })[info.device] || "Computador";
  function clock() {
    const d = new Date(), key = Math.floor(+d / 60000);
    if (clockKey === key) return;
    clockKey = key;
    const label = d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replaceAll(".", "").replaceAll(" de ", " ").replace(",", "");
    $("barDate").textContent = label[0].toUpperCase() + label.slice(1);
    $("barTime").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    if (trigger?.dataset.fly === "calendar") drawCalendar();
  }
  function hardware() {
    const showBattery = info.device === "notebook" && battery && info.battery !== false;
    $("barHardware").title = deviceName() + " · " + (showBattery ? (battery.charging ? "Na tomada" : "Na bateria") : "Desempenho");
    $("barBattery").hidden = !showBattery;
    $("barHardware").querySelector("svg.computer").style.display = showBattery ? "none" : "block";
    if (showBattery) {
      $("barBattery").innerHTML = battIcon(battery.level, battery.charging);
      $("barBattery").classList.toggle("low", battery.level <= .2 && !battery.charging);
      $("barMeter").textContent = Math.round(battery.level * 100) + "%";
    } else {
      $("barMeter").textContent = info.device === "notebook" ? "Notebook" : info.cpu == null ? deviceName() : info.cpu + "%";
    }
    $("barNetwork").dataset.state = info.network || "unknown";
    $("barNetwork").title = networkLabels[info.network] || "Conexão";
    $("barNetwork").setAttribute("aria-label", $("barNetwork").title);
  }
  window.bridge.onDesktop(d => {
    const deviceChanged = d.device !== info.device || d.battery !== info.battery;
    info = d;
    root.dataset.bar = d.style || "dark";
    root.dataset.device = d.device;
    if (deviceChanged) {
      notebookBattery = d.device === "notebook" && d.battery !== false;
      refreshBattery();
    }
    hardware();
    center.draw();
  });
  window.bridge.onSystem(d => { if (d.app && !/^(abreus[- ]desktop[- ]bar|electron)$/i.test(d.app)) $("foregroundApp").textContent = foregroundName(d.app); });
  window.bridge.onDnd(on => { $("barFocus").hidden = !on; });
  document.addEventListener("batteryupdate", hardware);
  const node = (kind, text, cls) => {
    const el = document.createElement(kind);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function close(restore = false) {
    if (!trigger) return;
    const old = trigger; trigger = null;
    center.unmount();
    if (popup.classList.contains("aiFly")) agentsPanel.close();
    if (popup.classList.contains("devFly")) devPanel.close();
    popup.hidden = true;
    popup.replaceChildren();
    old.setAttribute("aria-expanded", "false");
    if (restore) old.focus({ preventScroll: true });
    sendBox();
  }
  function act(action) {
    if (action === "aiPanel") return open($("barAi"));
    if (action === "devPanel") return open($("barDev"));
    if (action === "dashPanel") return open($("barControl"));
    close();
    clearTimeout(hoverTimer);
    if (action === "settings") return window.bridge.openSettings();
    if (action === "dnd") return window.bridge.toggleDnd();
    if (["quit","screen","search"].includes(action)) return window.bridge.desktopAction(action);
    if (action === "hide") {
      setOpen(false); window.BlackHole.cancel(notch); notch.classList.add("hidden"); return;
    }
    if (perms.length) return setOpen(true);
    if (action === "home") { showPanel(null); notch.classList.remove("details"); setOpen(true); return; }
    if (PANELS.includes(action)) { setOpen(true); showPanel(action, false); }
  }
  function heading(title, sub) {
    const row = node("div", null, "info");
    row.append(node("b", title), document.createTextNode(sub));
    popup.append(row);
  }
  function row(title, action, hint) {
    if (!title) return popup.append(node("hr"));
    const b = node("button", title);
    if (hint) b.append(node("small", hint));
    b.onclick = () => act(action);
    popup.append(b);
  }
  function drawCalendar() {
    popup.replaceChildren();
    const y = month.getFullYear(), m = month.getMonth(), today = new Date();
    const head = node("div", null, "calendarHead"), cells = node("div", null, "days");
    const title = month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const move = delta => {
      const b = node("button", delta < 0 ? "‹" : "›");
      b.setAttribute("aria-label", delta < 0 ? "Mês anterior" : "Próximo mês");
      b.onclick = () => { month = new Date(y, m + delta, 1); drawCalendar(); };
      return b;
    };
    head.append(move(-1), node("b", title[0].toUpperCase() + title.slice(1)), move(1));
    for (const day of "DSTQQSS") cells.append(node("span", day, "weekday"));
    for (const day of calendarGrid(y, m)) {
      const current = today.getFullYear() === y && today.getMonth() === m && today.getDate() === day;
      cells.append(node("span", day, current ? "today" : ""));
    }
    popup.append(head, cells);
    row(); row("Relógio mundial", "clockPanel"); row("Temporizador", "timerPanel");
  }
  function drawAudio() {
    const text = node("div", "Lendo o volume…", "info"), slider = node("input");
    slider.type = "range"; slider.min = 0; slider.max = 100; slider.disabled = true;
    slider.setAttribute("aria-label", "Volume do sistema");
    const update = () => { text.textContent = "Volume do sistema · " + slider.value + "%"; };
    slider.oninput = update;
    slider.onchange = () => window.bridge.quickSet("vol", Number(slider.value) / 100);
    popup.append(text, slider);
    window.bridge.quickGet().catch(() => null).then(s => {
      if (!Number.isFinite(s?.vol)) { text.textContent = "Volume indisponível"; return; }
      slider.disabled = false; slider.value = Math.round(s.vol * 100); update();
    });
    row(); row("Central de Controle", "dashPanel");
  }
  function drawMenu(type) {
    if (type === "ai") return agentsPanel.open(popup, () => close(true));
    if (type === "dev") return devPanel.open(popup, () => close(true));
    if (type === "controls") return center.mount();
    if (type === "calendar") { month = new Date(); return drawCalendar(); }
    if (type === "audio") return drawAudio();
    if (type === "brand" || type === "app") {
      heading("Abreus Desktop Bar", deviceName() + "  ·  " + (networkLabels[info.network] || "Windows"));
      if (info.reserve && info.reservationFailed) popup.append(node("div", "Modo sobreposto", "info"));
      row(); row("Ajustes da barra…", "settings"); row("Central de Controle", "dashPanel");
      row("Informações do sistema", "sysPanel"); row();
      row("Buscar…", "search"); row("Temporizador", "timerPanel");
      if (info.screens > 1) row("Próximo monitor", "screen", "Ctrl Alt M");
      row(); row("Ocultar barra", "hide", "Ctrl Alt N"); row("Encerrar", "quit");
    } else if (type === "files") {
      row("Buscar arquivos…", "search"); row("Bandeja de arquivos", "shelfPanel"); row("Links salvos", "linksPanel");
      row(); row("Notas rápidas", "notesPanel"); row("Área de transferência", "clipPanel");
    } else if (type === "tools") {
      row("Temporizador", "timerPanel"); row("Relógio mundial", "clockPanel"); row("Seletor de cores", "colorPanel");
      row(); row("Sistema", "sysPanel"); row("Desenvolvimento", "devPanel"); row("Agentes de IA", "aiPanel");
    } else if (type === "view") {
      row("Expandir recorte", "home"); row("Ocultar barra", "hide", "Ctrl Alt N");
      if (info.screens > 1) row("Próximo monitor", "screen", "Ctrl Alt M");
      row(); row(dndOn ? "Desativar Não Perturbe" : "Ativar Não Perturbe", "dnd"); row("Aparência…", "settings");
    } else if (type === "device") {
      heading(deviceName(), "Uso de CPU · " + (info.cpu == null ? "calculando" : info.cpu + "%"));
      if (notebookBattery && battery) heading("Bateria · " + Math.round(battery.level*100) + "%", $("power").textContent);
      row(); row("Detalhes do sistema", "sysPanel"); row("Tipo de computador…", "settings");
    }
  }
  function open(b) {
    if (b === trigger) return close(true);
    close();
    if (perms.length) return;
    clearTimeout(hoverTimer);
    if (searchOwnsFocus) { window.bridge.closeSearch(true); searchOwnsFocus = false; }
    setOpen(false);
    trigger = b; b.setAttribute("aria-expanded", "true");
    drawMenu(b.dataset.fly);
    popup.hidden = false;
    const r = b.getBoundingClientRect();
    const x = ["ai", "dev"].includes(b.dataset.fly) ? (r.left + r.right - popup.offsetWidth) / 2 : center.active() ? innerWidth - popup.offsetWidth - 10 : r.left > innerWidth / 2 ? r.right - popup.offsetWidth : r.left;
    popup.style.left = Math.max(10, Math.min(innerWidth - popup.offsetWidth - 10, x)) + "px";
    sendBox();
  }
  for (const b of bar.querySelectorAll("button")) {
    if (b.dataset.fly) {
      b.setAttribute("aria-expanded", "false");
      b.onmouseenter = () => { if (trigger && b !== trigger && !center.active() && !popup.matches(".devFly,.aiFly") && !["ai","dev","controls"].includes(b.dataset.fly)) open(b); };
    }
    b.onclick = () => b.dataset.fly ? open(b) : act(b.dataset.go);
    if (!b.hasAttribute("aria-label") && !b.textContent.trim() && b.title) b.setAttribute("aria-label", b.title);
  }
  for (const b of $("desktopShortcuts").querySelectorAll("button")) b.onclick = () => act(b.dataset.go);
  document.addEventListener("keydown", e => {
    if (!trigger) return;
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    const dir = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (dir && e.target.tagName !== "INPUT") {
      e.preventDefault();
      const items = [...popup.querySelectorAll("button:not(:disabled),input:not(:disabled)")].filter(el => el.getClientRects().length);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      items[(i < 0 ? dir > 0 ? 0 : items.length - 1 : (i + dir + items.length) % items.length)]?.focus();
    }
  });
  document.addEventListener("pointerdown", e => { if (!bar.contains(e.target) && !popup.contains(e.target)) close(); });
  window.addEventListener("blur", () => { if (!devPanel.picking()) close(); });
  window.addEventListener("resize", () => { close(); sendBox(); });
  for (const el of [bar, popup]) {
    el.onmouseenter = () => window.bridge.hover(true);
    el.onmouseleave = () => window.bridge.hover(false);
  }
  function sync() {
    const active = notch.dataset.shape === "mac" && !notch.classList.contains("hidden");
    bar.hidden = !active;
    if (!active || notch.classList.contains("open")) close();
    sendBox();
  }
  new MutationObserver(sync).observe(notch, { attributes: true, attributeFilter: ["data-shape", "class"] });
  new ResizeObserver(sendBox).observe(popup);
  clock(); setInterval(clock, 1000); sync();
  return { openControls: () => open($("barControl")), openDev: () => open($("barDev")), openAi: () => open($("barAi")) };
}
