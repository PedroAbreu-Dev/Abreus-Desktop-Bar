const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { EventEmitter } = require("events");

const source = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
// Take the helper (when the fix has it) and toggleRadio, so the test runs on the base commit too and fails on its assertions.
const toggleAt = source.indexOf("function toggleRadio(");
const helperAt = source.indexOf("function radioToggleMessage(");
const end = source.indexOf("// ---- quick settings panel", toggleAt);
const piece = source.slice(helperAt >= 0 ? helperAt : toggleAt, end);

// Runs toggleRadio with a fake radios.ps1 process that prints `stdout`, writes `stderr` and exits with `code`.
function toggle(kind, stdout, stderr, code) {
  const sent = [];
  let proc = null;
  const context = {
    spawn() { proc = new EventEmitter(); proc.stdout = new EventEmitter(); proc.stderr = new EventEmitter(); return proc; },
    PS: [], __dirname: "/app/src", path, send: (channel, msg) => sent.push([channel, msg]),
  };
  vm.runInNewContext(`${piece}; toggleRadio(${JSON.stringify(kind)});`, context);
  proc.stdout.emit("data", stdout);
  proc.stderr.emit("data", stderr);
  proc.emit("exit", code);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0][0], "searchDone");
  return sent[0][1];
}

test("a successful toggle reports the new state", () => {
  assert.strictEqual(toggle("wifi", '{"wifi":"On"}\r\n', "", 0), "Wi-Fi turned on");
});

test("the script reporting a missing radio gives the not-found message", () => {
  assert.strictEqual(toggle("wifi", '{"error":"no wifi radio"}', "", 1), "No Wi-Fi found on this PC");
});

test("a script that fails with an error on stderr shows the reason, not a missing radio", () => {
  const msg = toggle("wifi", "", "Access to the WinRT API is denied.\r\nAt radios.ps1:12 char:1\r\n", 1);
  assert.strictEqual(msg, "Couldn't change Wi-Fi: Access to the WinRT API is denied.");
});

test("a non-zero exit with no output never says the radio is missing", () => {
  const msg = toggle("bluetooth", "", "", 1);
  assert.ok(msg.startsWith("Couldn't change Bluetooth:"), msg);
});
