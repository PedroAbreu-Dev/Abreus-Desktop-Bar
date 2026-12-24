const test = require("node:test");
const assert = require("node:assert");
const calendar = require("../src/calendar");

// A server that accepts the connection but never answers: the request only
// ends when the caller's signal aborts it.
test("a calendar feed that never answers gives up on its timeout", async () => {
  const realFetch = globalThis.fetch;
  const realTimeout = AbortSignal.timeout;
  globalThis.fetch = (url, opts = {}) => new Promise((_, reject) => {
    const fail = () => reject(opts.signal.reason);
    if (!opts.signal) return; // no signal: hangs forever, as before the fix
    if (opts.signal.aborted) return fail();
    opts.signal.addEventListener("abort", fail);
  });
  // Make the timeout fire at once so the test does not wait for the real delay.
  AbortSignal.timeout = () => AbortSignal.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
  let timer;
  try {
    const event = new Promise(resolve => {
      calendar.poll("https://calendar.example.test/feed.ics", resolve);
    });
    const outcome = await Promise.race([
      event,
      new Promise(resolve => { timer = setTimeout(() => resolve("no event"), 1000); }),
    ]);
    assert.notStrictEqual(outcome, "no event", "the poll never reported back");
    assert.match(outcome.error, /timeout/i);
  } finally {
    clearTimeout(timer);
    calendar.poll(null, () => {}); // stop the five-minute repeat
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
  }
});
