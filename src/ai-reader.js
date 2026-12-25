// The worker keeps only local counters between refreshes. No transcripts
// cross the worker boundary, and it is created only on first panel open.
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");

if (!isMainThread && workerData?.barUsage) {
  const { localReader } = require("./ai-metrics");
  const claude = workerData.claude ? localReader(workerData.claude, "claude") : null;
  const codex = localReader(workerData.codex, "codex");
  parentPort.on("message", async now => {
    const reports = await Promise.all([claude ? claude(now).catch(() => null) : null, codex(now).catch(() => null)]);
    parentPort.postMessage(reports);
  });
}

function usageReader(claude, codex) {
  let worker, pending;
  function start() {
    const instance = new Worker(__filename, { workerData:{ barUsage:true, claude, codex } });
    function stop() {
      if (worker !== instance) return;
      worker = null;
      pending?.resolve([null, null]);
      pending = null;
    }
    instance.on("error", stop);
    instance.on("exit", stop);
    instance.on("message", reports => {
      if (worker !== instance) return;
      instance.unref();
      pending?.resolve(reports);
      pending = null;
    });
    return instance;
  }
  return {
    read(now = Date.now()) {
      if (pending) return pending.promise;
      worker ||= start();
      pending = Promise.withResolvers();
      worker.ref();
      worker.postMessage(now);
      return pending.promise;
    },
    close() { return worker?.terminate(); },
  };
}
module.exports = { usageReader };
