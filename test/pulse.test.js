const { test } = require("node:test");
const assert = require("node:assert/strict");
const { pulseState, pulseDuration } = require("../renderer/pulse");
const { shapeRect } = require("../src/shape");
const { forNotch, encode, decode } = require("../src/theme-studio");

test("idle and media have different expanded views", () => {
  assert.deepEqual(pulseState({}), { compact: "rest", page: "clock", split: false });
  assert.deepEqual(pulseState({ media: true }), { compact: "media", page: "player", split: false });
});

test("timer has its own surface only while there is music", () => {
  assert.deepEqual(pulseState({ timer: true }), { compact: "timer", page: "clock", split: false });
  assert.deepEqual(pulseState({ timer: true, media: true }), { compact: "media", page: "player", split: true });
});

test("recording stays visible even with two other activities", () => {
  assert.deepEqual(pulseState({ media: true, timer: true, recording: true }),
    { compact: "activity", page: "details", split: false });
  assert.equal(pulseState({ media: true, timer: true, pet: true }).split, false);
  assert.equal(pulseState({ agent: true }).page, "details");
});

test("remaining times never show negative seconds or wrap hours", () => {
  assert.deepEqual([-1, 5.5, 60, 3599, 3600, 7291].map(pulseDuration),
    ["0:00", "0:05", "1:00", "59:59", "1:00:00", "2:01:31"]);
});

test("clickable rectangle excludes the gap above Pulse, including when scaled", () => {
  const win = { width: 860, height: 355 };
  const pill = { x: 281, y: 10, width: 126, height: 37 };
  assert.deepEqual(shapeRect(pill, 1.25, win), { x: 351, y: 12, width: 158, height: 47 });
  assert.equal(shapeRect({ ...pill, y: -1 }, 1, win), null);
  assert.equal(shapeRect({ ...pill, y: NaN }, 1, win), null);
  assert.equal(shapeRect({ ...pill, y: 400 }, 1, win), null);
});

test("Pulse survives a theme export and keeps existing shapes selectable", () => {
  const preset = { themeBase: "midnight", pillShape: "pulse", motion: "bouncy", accent: "album" };
  assert.deepEqual(decode(encode(preset)), preset);
  for (const pillShape of ["island", "notch", "pulse"]) assert.equal(forNotch({ pillShape }).pillShape, pillShape);
});
