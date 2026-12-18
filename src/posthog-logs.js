// PostHog log capture for the main process (OTLP over HTTP).
// Only lines written through log() below are exported; the app's console output is not touched.
// Everything here is best-effort: a missing package, host or network error must never affect the app.
const POSTHOG_TOKEN = process.env.POSTHOG_PROJECT_TOKEN || "phc_pP3mTdrQ332W4haHdEpY8BhRhfxq8WgQUV9xM3D6cRLh";
const POSTHOG_HOST = process.env.POSTHOG_HOST || "https://eu.i.posthog.com";

let provider = null, logger = null;

function start({ version, packaged }) {
  if (logger) return;
  if (!POSTHOG_TOKEN || !POSTHOG_HOST) {
    if (!packaged) console.warn("POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured");
    return;
  }
  try {
    const { LoggerProvider, BatchLogRecordProcessor } = require("@opentelemetry/sdk-logs");
    const { OTLPLogExporter } = require("@opentelemetry/exporter-logs-otlp-http");
    const { resourceFromAttributes } = require("@opentelemetry/resources");
    provider = new LoggerProvider({
      resource: resourceFromAttributes({
        "service.name": "islet-desktop",
        "service.version": version,
        "deployment.environment": packaged ? "production" : "development",
      }),
      processors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({
        url: `${POSTHOG_HOST}/i/v1/logs`,
        headers: { Authorization: `Bearer ${POSTHOG_TOKEN}` },
      }) })],
    });
    // taken from our own provider, not the global logs API, which can stay a no-op
    logger = provider.getLogger("islet-posthog");
  } catch (e) {
    provider = logger = null;
    console.warn("posthog logs", e.message);
  }
}

// attributes must be small, non-sensitive facts (no paths, tokens or user content)
function log(severityText, body, attributes = {}) {
  if (!logger) return;
  try { logger.emit({ severityText, body, attributes }); } catch { /* never break the app */ }
}

// emit and move on: the flush runs in the background and its failure is swallowed
function flush() {
  if (!provider) return;
  try { provider.forceFlush().catch(() => {}); } catch { /* ignore */ }
}

module.exports = { start, log, flush };
