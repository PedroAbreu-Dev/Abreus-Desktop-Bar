// The compact activity and the page revealed by hover are chosen together.
// A permission prompt must never end up behind the player.
function pulseState({ media, timer, recording, agent, status, pet }) {
  const split = !!(media && timer && !recording && !pet);
  const compact = recording || pet ? "activity" : media ? "media" : timer ? "timer"
    : agent || status ? "activity" : "rest";
  const page = recording || (agent && !media && !timer) ? "details"
    : media ? "player" : "clock";
  return { compact, page, split };
}

function pulseDuration(seconds) {
  const t = Math.max(0, Math.floor(seconds || 0));
  const two = v => String(v).padStart(2, "0");
  return (t >= 3600 ? Math.floor(t / 3600) + ":" : "") +
    (t >= 3600 ? two(Math.floor(t / 60) % 60) : Math.floor(t / 60)) + ":" + two(t % 60);
}

if (typeof module !== "undefined") module.exports = { pulseState, pulseDuration };

function renderPulse(now, { chip, building, recOn, agentNow }) {
  const countdown = timerEnd > now;
  const timer = countdown || !!stopwatchStart;
  const seconds = countdown ? Math.ceil((timerEnd - now) / 1000) : (now - stopwatchStart) / 1000;
  const time = timer ? pulseDuration(seconds) : "";
  const state = pulseState({
    media: !!track, timer, recording: recOn, agent: agentNow || building,
    status: !!chip, pet: theme.pet === true,
  });
  notch.dataset.compact = state.compact;
  if (!state.split) notch.classList.remove("showCountdown");
  notch.dataset.page = notch.classList.contains("showCountdown") ? "clock" : state.page;
  notch.classList.toggle("split", state.split);
  notch.classList.toggle("timed", timer);
  notch.classList.toggle("has-cover", !!track?.art);
  const text = countdown ? (timerLabel === "Timer" ? "Temporizador" : timerLabel) : "Cronômetro";
  setText($("pulseTime"), time);
  setText($("pulsePrimary"), timer ? time : new Date(now).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  setText($("pulseCaption"), timer ? text : new Date(now).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }));
  $("pulseStop").hidden = !timer;
  $("pulseOrbit").title = text + " · " + time;
  $("pulseOrbit").setAttribute("aria-label", $("pulseOrbit").title);
  notch.setAttribute("aria-label", track ? [track.title, track.artist, time].filter(Boolean).join(", ")
    : timer ? text + " " + time : "Abreus Desktop Bar. Clique para expandir");
  if (state.split) {
    const progress = countdown && timerTotal ? (timerEnd - now) / timerTotal : (seconds % 60) / 60;
    notch.style.setProperty("--orbit", Math.min(1, progress) * 100 + "%");
  }
}

// Reuse the existing panels and media IPC, including the keyboard controls.
function bindPulse() {
  const more = () => { notch.classList.add("details"); $("pulseBack").focus({ preventScroll: true }); };
  document.querySelectorAll(".pulseMore").forEach(b => b.onclick = more);
  $("pulseBack").onclick = () => { notch.classList.remove("details"); notch.focus({ preventScroll: true }); };
  $("pulseClosePanel").onclick = () => {
    if (searchOwnsFocus) { window.bridge.closeSearch?.(); searchOwnsFocus = false; }
    showPanel(null); notch.classList.remove("details"); notch.focus({ preventScroll: true });
  };
  $("pulseStop").onclick = () => timerEnd > Date.now() ? window.bridge.timerStart(0) : window.bridge.stopwatchToggle();
  const pill = notch.querySelector(".pill");
  // A running tray timer can still be checked and stopped beside the player.
  const openCountdown = () => {
    notch.classList.add("showCountdown");
    notch.dataset.page = "clock";
    setOpen(true);
  };
  pill.onclick = e => {
    if (!isPulse() || notch.classList.contains("open") || notch.classList.contains("toast")) return;
    clearTimeout(hoverTimer);
    if (e.target.closest("#pulseOrbit")) openCountdown();
    else setOpen(true);
  };
  $("pulseOrbit").onmouseenter = () => {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(openCountdown, 260);
  };
  $("pulseOrbit").onmouseleave = () => {
    if (hovering && !notch.classList.contains("open")) {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => setOpen(true), 180);
    }
  };
  // Visibility and pointer-events alone don't exclude hidden controls from Tab.
  const layers = [pill, notch.querySelector(".full"), $("dock"), notch.querySelector(".toastv")];
  const syncFocus = () => {
    const open = notch.classList.contains("open"), toast = notch.classList.contains("toast");
    const visible = [!open && !toast, open, open && notch.classList.contains("dash"), !open && toast];
    layers.forEach((layer, i) => { layer.inert = !visible[i] || notch.classList.contains("hidden"); });
  };
  new MutationObserver(syncFocus).observe(notch, { attributes: true, attributeFilter: ["class"] });
  syncFocus();
}

function isPulse() { return ["mac", "pulse"].includes(notch.dataset.shape); }
