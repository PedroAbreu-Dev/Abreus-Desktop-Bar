// The running timer, Pomodoro phase and stopwatch, kept in userData/timers.json so a restart or
// an update doesn't cancel them (#374). restore() checks everything: the file may be damaged,
// hand-edited, or written before the clock was changed.
const MAX = 600 * 60000;
const time = v => (Number.isFinite(v) && v > 0 ? v : 0);

function phase(p) {
  if (!p || (p.phase !== "focus" && p.phase !== "break")) return null;
  if (!Number.isInteger(p.round) || p.round < 1 || p.round > 4) return null;
  if (!Number.isFinite(p.min) || p.min <= 0 || p.min > 600 || typeof p.label !== "string") return null;
  return { phase: p.phase, round: p.round, min: p.min, label: p.label };
}
const counts = s => (s && Number.isFinite(s.rounds) && Number.isFinite(s.min) ? { rounds: s.rounds, min: s.min } : null);

// { running, finished, stopwatchStart }: at most one of running / finished is set; finished ran
// out while Islet was closed
function restore(raw, now = Date.now()) {
  const s = raw && typeof raw === "object" ? raw : {};
  const end = time(s.end), start = time(s.stopwatchStart);
  const timer = end && end - now <= MAX
    ? { end, label: typeof s.label === "string" && s.label ? s.label : "Timer", phaseStart: time(s.phaseStart), pomo: phase(s.pomo), session: counts(s.session) }
    : null;
  return { running: timer && end > now ? timer : null, finished: timer && end <= now ? timer : null, stopwatchStart: start <= now ? start : 0 };
}

module.exports = { restore };
