// Geometry is in Electron DIPs except for the native AppBar protocol.
const { shapeRect } = require("./shape");
const BAR = 32;
const portable = new Set([8, 9, 10, 11, 14, 30, 31, 32]);
const stationary = new Set([3, 4, 5, 6, 7, 13, 15, 16, 17, 23, 24, 33, 34, 35, 36]);

function detectDevice(info = {}, override = "auto") {
  if (["desktop", "notebook"].includes(override)) return override;
  const types = [info.chassis].flat().map(Number);
  // An external display/dock does not make a portable machine a desktop.
  // Conversely, a USB UPS can make Windows report a battery on a tower.
  if (types.some(v => portable.has(v))) return "notebook";
  if (types.some(v => stationary.has(v))) return "desktop";
  if (Number(info.pcType) === 2) return "notebook";
  if ([1, 3, 4, 5, 6, 7].includes(Number(info.pcType))) return "desktop";
  if (info.battery === true) return "notebook";
  if (info.battery === false) return "desktop";
  return "unknown";
}

function barShape(box, scale, win) {
  const pill = shapeRect(box, scale, win);
  if (!pill) return [];
  const rects = [pill];
  if (box.bar && box.width > 0) {
    rects.push({ x: 0, y: 0, width: win.width, height: Math.ceil(BAR * scale) });
    const menu = box.menu && shapeRect(box.menu, scale, win);
    if (menu && menu.x < win.width) rects.push(menu);
  }
  return rects;
}

function layout(display, zoom, reserved, withControls = false) {
  const { bounds, workArea = bounds } = display;
  const width = reserved?.width || workArea.width;
  const scale = Math.min(zoom, width / 660);
  return { x: reserved?.x ?? workArea.x, y: reserved?.y ?? workArea.y,
    width, height: Math.min(Math.round((withControls ? 568 : 370) * scale), bounds.height), scale };
}

function networkType(interfaces) {
  const active = Object.entries(interfaces).filter(([, ips]) => ips?.some(ip => !ip.internal && !ip.address.startsWith("fe80:")));
  if (active.some(([key]) => /wi-?fi|wlan|wireless|sem fio/i.test(key))) return "wifi";
  return active.length ? "wired" : "offline";
}

function cpuCounter() {
  let last;
  return cpus => {
    const next = cpus.reduce((r, { times }) => {
      r.idle += times.idle;
      r.total += Object.values(times).reduce((a, b) => a + b, 0);
      return r;
    }, { idle: 0, total: 0 });
    const p = last; last = next;
    if (!p || p.total >= next.total) return null;
    return Math.min(100, Math.max(0, Math.round(100 * (1 - (next.idle - p.idle) / (next.total - p.total)))));
  };
}

module.exports = { BAR, detectDevice, barShape, layout, networkType, cpuCounter };
