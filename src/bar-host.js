// The shell manages the work area. Never write global work-area settings.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { BAR } = require("./desktop-bar");

function barHost(screen, changed) {
  let worker, lastRequest, reserved, failed = false, closing = false;
  function start() {
    const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "appbar.ps1")];
    worker = spawn("powershell.exe", args, { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const ended = () => {
      if (closing || failed) return;
      failed = true; reserved = null; changed();
    };
    worker.on("error", ended);
    worker.on("exit", ended);
    worker.stdin.on("error", ended);
    createInterface({ input: worker.stdout }).on("line", line => {
      if (closing || failed || lastRequest === "off") return;
      if (line === "failed") return ended();
      const [x, y, width, height] = line.trim().split(" ").map(Number);
      if (![x, y, width, height].every(Number.isInteger) || width < 1 || height < 1) return;
      const point = screen.screenToDipPoint({ x, y });
      const display = screen.getDisplayNearestPoint(point);
      if (display.id !== lastRequest?.display) return;
      reserved = { ...point, width: Math.round(width / display.scaleFactor) };
      changed();
    });
  }
  return {
    position(display, scale, enabled) {
      if (closing || failed || process.platform !== "win32") return null;
      if (!enabled) {
        if (worker && lastRequest !== "off") worker.stdin.write("off\n");
        lastRequest = "off"; reserved = null; return null;
      }
      if (!worker) start();
      const b = display.bounds;
      const point = screen.dipToScreenPoint({ x: Math.floor(b.x + b.width / 2), y: Math.floor(b.y + b.height / 2) });
      const command = [point.x, point.y, Math.ceil(BAR * scale * display.scaleFactor)].join(" ");
      if (lastRequest?.command !== command || lastRequest?.display !== display.id) {
        lastRequest = { command, display: display.id };
        reserved = null;
        worker.stdin.write(command + "\n");
      }
      return reserved;
    },
    failed: () => failed,
    stop() { closing = true; worker?.stdin.end(); },
  };
}
module.exports = { barHost };
