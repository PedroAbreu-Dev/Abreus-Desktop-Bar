const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const timerState = require("../src/timer-state");

const MIN = 60000, now = Date.UTC(2026, 11, 21, 10);

test("a running timer, its label and the stopwatch come back (#374)", () => {
  const s = timerState.restore({ end: now + 5 * MIN, label: "Tea", stopwatchStart: now - MIN }, now);
  assert.deepStrictEqual(s, { running: { end: now + 5 * MIN, label: "Tea", phaseStart: 0, pomo: null, session: null }, finished: null, stopwatchStart: now - MIN });
});
test("a timer that ran out while Islet was closed is finished, not running", () => {
  const s = timerState.restore({ end: now - MIN, label: "Tea" }, now);
  assert.strictEqual(s.running, null);
  assert.deepStrictEqual(s.finished, { end: now - MIN, label: "Tea", phaseStart: 0, pomo: null, session: null });
});
test("damaged or impossible state is ignored", () => {
  const none = { running: null, finished: null, stopwatchStart: 0 };
  for (const bad of [null, [], "x", {}, { end: "soon" }, { end: now + 700 * MIN }, { stopwatchStart: now + MIN }, { stopwatchStart: -5 }]) assert.deepStrictEqual(timerState.restore(bad, now), none);
  assert.strictEqual(timerState.restore({ end: now + MIN, label: 7, pomo: { phase: "nap", round: 1 } }, now).running.label, "Timer");
  assert.strictEqual(timerState.restore({ end: now + MIN, pomo: { phase: "focus", round: 9, min: 25, label: "x" } }, now).running.pomo, null);
});

// the timer section of main.js, run against a throwaway profile; open() again is a restart
const source = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
const from = source.indexOf("// ---- timer + pomodoro ----"), piece = source.slice(from, source.indexOf("// ---- login item", from));
function profile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-timer-"));
  const clock = { now };
  const open = () => {
    const sent = [], handlers = {}; let pending = null;
    const FakeDate = class extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } };
    const context = {
      fs, path, console, Date: FakeDate, app: { getPath: () => dir }, config: { focusDnd: true }, focusDnd: false, timerState,
      pomodoro: require("../src/pomodoro"), focusLog: require("../src/focus-log"),
      send: (ch, v) => sent.push([ch, v]), sendDnd() {}, flushMissed() {}, buildMenu() {},
      ipcMain: { handle() {}, on: (n, fn) => { handlers[n] = fn; } },
      setTimeout: (fn, ms) => (pending = { fn, ms }), clearTimeout() { pending = null; },
    };
    vm.runInNewContext(`${piece}; globalThis.api = { setTimer, startPomodoro, toggleStopwatch, restoreTimers, announceFinished, get end() { return timerEnd; }, get label() { return timerLabel; }, get pomo() { return pomo; }, get watch() { return stopwatchStart; } };`, context);
    return { api: context.api, sent, handlers, focusDnd: () => context.focusDnd, get pending() { return pending; }, fire() { const p = pending; pending = null; clock.now += p.ms; p.fn(); } };
  };
  return { dir, clock, open, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("a labelled timer of any length keeps its deadline across a restart (#372, #374)", () => {
  const p = profile();
  try {
    const a = p.open();
    a.api.setTimer(90, "Tea");
    p.clock.now += 30 * MIN;
    const b = p.open();
    b.api.restoreTimers();
    assert.deepStrictEqual([b.api.end, b.api.label, b.pending.ms], [now + 90 * MIN, "Tea", 60 * MIN]);
    b.fire();
    assert.strictEqual(b.sent.filter(([c]) => c === "timerDone").length, 1);
    const c = p.open(); c.api.restoreTimers(); c.api.announceFinished();
    assert.strictEqual(c.api.end, 0);
    assert.ok(!c.sent.some(([ch]) => ch === "timerDone"), "already announced");
  } finally { p.done(); }
});
test("a timer that ended while closed is announced once", () => {
  const p = profile();
  try {
    p.open().api.setTimer(5, "Tea");
    p.clock.now += 60 * MIN;
    const b = p.open();
    b.api.restoreTimers(); b.api.announceFinished(); b.api.announceFinished();
    assert.deepStrictEqual(b.sent.filter(([c]) => c === "timerDone").map(([, v]) => v.label), ["Tea"]);
    const c = p.open(); c.api.restoreTimers(); c.api.announceFinished();
    assert.ok(!c.sent.some(([ch]) => ch === "timerDone"));
  } finally { p.done(); }
});
test("a Pomodoro goes on after a restart, and one that ended while closed logs its round once", () => {
  const p = profile();
  try {
    p.open().api.startPomodoro();
    p.clock.now += 10 * MIN;
    const b = p.open(); b.api.restoreTimers();
    assert.strictEqual(b.api.label, "Focus 1/4");
    assert.strictEqual(b.focusDnd(), true);
    b.fire();
    assert.strictEqual(b.api.label, "Break");
    const rounds = () => Object.values(JSON.parse(fs.readFileSync(path.join(p.dir, "focus.json"), "utf8")).days).reduce((n, d) => n + d.rounds, 0);
    assert.strictEqual(rounds(), 1);
    b.fire(); // focus round 2 starts
    p.clock.now += 300 * MIN;
    for (let i = 0; i < 2; i++) { const c = p.open(); c.api.restoreTimers(); c.api.announceFinished(); assert.strictEqual(c.api.pomo, null); }
    assert.strictEqual(rounds(), 2);
  } finally { p.done(); }
});
test("cancelling a timer and stopping the stopwatch are remembered too", () => {
  const p = profile();
  try {
    const a = p.open(); a.api.setTimer(5); a.api.toggleStopwatch();
    const b = p.open(); b.api.restoreTimers();
    assert.strictEqual(b.api.watch, now);
    b.api.setTimer(0); b.api.toggleStopwatch();
    const c = p.open(); c.api.restoreTimers();
    assert.deepStrictEqual([c.api.end, c.api.watch], [0, 0]);
  } finally { p.done(); }
});
test("the Timer tool's lengths and labels are checked in main (#372)", () => {
  const p = profile();
  try {
    const a = p.open(), start = a.handlers.timerStart;
    start(null, 7, "  Tea \n time  ");
    assert.deepStrictEqual([a.api.end, a.api.label], [now + 7 * MIN, "Tea time"]);
    for (const bad of [601, -1, NaN, "7", 0.2]) start(null, bad);
    assert.strictEqual(a.api.end, now + 7 * MIN);
    start(null, 600, { toString: () => "x" });
    assert.deepStrictEqual([a.api.end, a.api.label], [now + 600 * MIN, "Timer"]);
    start(null, 0);
    assert.strictEqual(a.api.end, 0);
  } finally { p.done(); }
});
