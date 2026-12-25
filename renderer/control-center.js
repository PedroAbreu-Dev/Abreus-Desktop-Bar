// Only show controls with a working source. "Off" and zero are valid readings.
function controlCapabilities(device, state = {}) {
  state ??= {};
  const notebook = device.device === "notebook";
  const wifi = typeof state.wifi === "boolean", bluetooth = typeof state.bluetooth === "boolean";
  return {
    wifi, bluetooth, network: !wifi || device.network === "wired",
    bright: notebook && Number.isFinite(state.bright),
    vol: Number.isFinite(state.vol),
    power: notebook && device.battery === true,
    lid: notebook && typeof state.lid === "boolean",
    airplane: notebook && (wifi || bluetooth) && typeof state.airplane === "boolean",
  };
}
if (typeof module !== "undefined") module.exports = { controlCapabilities };

// The popup shares the existing Windows volume mixer and playback handlers. It
// never starts a new media session or silently changes a setting on opening.
function createControlCenter(host, device, dismiss) {
  const find = selector => host.querySelector(selector);
  const active = () => host.classList.contains("cc");
  const levels = ["bright", "vol"];
  const pending = new Set(), adjusting = new Set();
  const mixer = $("qMixer"), mixerParent = mixer.parentElement;
  let data = {}, generation = 0, refreshed = 0, mixerTimer, lastCover;
  let writes = Promise.resolve();
  const latestLevel = new Map();
  function showStatus(message) {
    if (!active()) return;
    const label = find(".ccFeedback");
    label.hidden = !message;
    label.textContent = message;
  }
  function appearance() {
    if (!active()) return;
    const dark = device().style !== "light";
    const focus = find('[data-switch="focus"]'), style = find('[data-switch="style"]');
    focus.setAttribute("aria-pressed", String(dndOn));
    focus.querySelector(".ccText span").textContent = dndOn ? "Não Perturbe" : "Desativado";
    style.setAttribute("aria-pressed", String(dark));
    style.querySelector(".ccText span").textContent = dark ? "Escura" : "Clara";
  }
  function media() {
    if (!active()) return;
    const song = find(".ccSong");
    song.hidden = !track;
    if (!track) return;
    const cover = find(".ccCover img");
    if (lastCover !== track.art) {
      lastCover = track.art;
      cover.hidden = !track.art;
      if (track.art) cover.src = track.art; else cover.removeAttribute("src");
    }
    find(".ccTrack strong").textContent = track.title || "Reproduzindo";
    find(".ccTrack span").textContent = track.artist || track.source || "";
    song.classList.toggle("playing", !!track.playing);
    find('[data-play="play"]').setAttribute("aria-label", track.playing ? "Pausar" : "Reproduzir");
  }
  function paintSlider(row, value) {
    const percent = Math.max(0, Math.min(100, Math.round(value)));
    row.querySelector("output").textContent = percent + "%";
    row.style.setProperty("--progress", String(percent / 100));
    row.querySelector("input").setAttribute("aria-valuetext", percent + "%");
  }
  function draw() {
    if (!active()) return;
    const info = device(), available = controlCapabilities(info, data);
    const network = find('[data-link="network"]');
    network.hidden = !available.network;
    find(".ccPair").classList.toggle("solo", !available.bluetooth && !(available.wifi && available.network));
    const wired = info.network === "wired", online = wired || info.network === "wifi";
    network.querySelector("strong").textContent = wired ? "Ethernet" : info.network === "wifi" ? "Wi-Fi" : "Rede";
    network.querySelector("span").textContent = online ? "Conectado" : info.network === "offline" ? "Sem conexão" : "Ajustes";
    network.classList.toggle("connected", online);
    for (const key of ["wifi", "bluetooth"]) {
      const line = find('[data-link="' + key + '"]');
      line.hidden = !available[key];
      const button = line.querySelector("[data-switch]");
      button.setAttribute("aria-pressed", String(!!data[key]));
      line.querySelector("span").textContent = data[key] ? (key === "wifi" && info.network === "wifi" ? "Conectado" : "Ativado") : "Desativado";
    }
    for (const key of levels) {
      const row = find('[data-level="' + key + '"]');
      row.hidden = !available[key];
      if (!available[key] || adjusting.has(key) || pending.has(key)) continue;
      const slider = row.querySelector("input");
      slider.value = Math.round(data[key] * (key === "vol" ? 100 : 1));
      paintSlider(row, slider.value);
    }
    const mute = find('[data-switch="mute"]');
    mute.setAttribute("aria-pressed", String(!!data.mute));
    mute.title = data.mute ? "Ativar som" : "Silenciar";
    mute.setAttribute("aria-label", mute.title);
    const power = find("#ccPower");
    power.hidden = !(available.power && battery);
    if (!power.hidden) {
      const percent = Math.round(battery.level * 100);
      power.querySelector("span").innerHTML = battIcon(battery.level, battery.charging);
      power.querySelector("strong").textContent = percent + "%";
    }
    appearance();
  }
  async function refresh() {
    const request = ++generation;
    if (!refreshed) showStatus("Lendo controles…");
    const next = await window.bridge.quickGet().catch(() => null);
    if (request !== generation || !active()) return;
    data = next || {};
    refreshed = Date.now();
    draw();
    showStatus(next ? "" : "Não foi possível consultar o Windows.");
  }
  function change(kind, value) {
    // Serialize writes so an earlier, slower PowerShell response cannot undo a later edit.
    const request = ++generation;
    pending.add(kind);
    const button = find('[data-switch="' + kind + '"]');
    if (button) button.disabled = true;
    showStatus("");
    if (levels.includes(kind)) latestLevel.set(kind, request);
    writes = writes.then(async () => {
      // Repeated arrow keys can queue many edits during a single Windows read.
      if (levels.includes(kind) && latestLevel.get(kind) !== request) return;
      const next = await window.bridge.quickSet(kind, value).catch(() => null);
      if (request !== generation) return;
      data = next || data;
      refreshed = Date.now();
      pending.clear();
      if (!active()) return;
      host.querySelectorAll("[data-switch]:disabled").forEach(b => { b.disabled = false; });
      draw();
      const mismatch = !next || (levels.includes(kind) ? !Number.isFinite(next[kind]) ||
        Math.abs(next[kind] - value) > (kind === "vol" ? .015 : 1) : next[kind] !== value);
      if (mismatch) showStatus("O Windows não aplicou a alteração.");
    });
  }
  function toggleMixer() {
    const open = mixer.hidden;
    clearInterval(mixerTimer);
    find("#ccMix").setAttribute("aria-expanded", String(open));
    mixer.hidden = !open;
    if (open) {
      find("#ccMixerSlot").append(mixer);
      mixerDo();
      mixerTimer = setInterval(() => { if (!document.hidden) mixerDo(); }, 4000);
    }
  }
  function mount() {
    host.classList.add("cc");
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-label", "Central de Controle");
    host.append($("controlCenterTemplate").content.cloneNode(true));
    lastCover = null;
    find(".ccCover img").onerror = e => { e.target.hidden = true; };
    find("#ccSettings").onclick = () => { dismiss(); window.bridge.openSettings(); };
    find("#ccMix").onclick = toggleMixer;
    for (const b of host.querySelectorAll("[data-system]")) b.onclick = () => {
      dismiss(); window.bridge.desktopAction(b.dataset.system);
    };
    for (const b of host.querySelectorAll("[data-switch]")) b.onclick = () => {
      const key = b.dataset.switch;
      if (key === "focus") return window.bridge.toggleDnd();
      if (key === "style") return window.bridge.desktopAction("appearance");
      change(key, !data[key]);
    };
    for (const b of host.querySelectorAll("[data-play]")) b.onclick = () => { $(b.dataset.play).click(); media(); };
    for (const key of levels) {
      const row = find('[data-level="' + key + '"]'), slider = row.querySelector("input");
      slider.oninput = () => { adjusting.add(key); paintSlider(row, slider.value); };
      slider.onchange = () => {
        adjusting.delete(key);
        change(key, Number(slider.value) / (key === "vol" ? 100 : 1));
      };
      slider.onpointercancel = () => { adjusting.delete(key); draw(); };
    }
    if (Date.now() - refreshed > 30000) { data = {}; refreshed = 0; }
    draw(); media();
    const session = generation;
    writes.then(() => { if (active() && session === generation) refresh(); });
  }
  function unmount() {
    if (!active()) return;
    generation++; pending.clear(); adjusting.clear();
    clearInterval(mixerTimer);
    mixer.hidden = true;
    if (mixer.parentElement !== mixerParent) mixerParent.append(mixer);
    host.classList.remove("cc");
    host.removeAttribute("role");
    host.setAttribute("aria-label", "Menu da barra");
  }
  window.bridge.onVolumeHud(h => {
    if (!active() || h.kind === "mic") return;
    if (h.kind === "brightness") data.bright = h.level * 100;
    else { data.vol = h.level; data.mute = h.muted; }
    draw();
  });
  window.bridge.onMedia(media);
  window.bridge.onDnd(appearance);
  document.addEventListener("batteryupdate", draw);
  return { mount, unmount, draw, active };
}
