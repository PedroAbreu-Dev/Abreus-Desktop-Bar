// Windows ICO for the A monogram. Same coordinates as settings/mark.svg.
const fs = require("node:fs");
const path = require("node:path");
const sizes = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
function sample(x, y) {
  const distance = Math.hypot(Math.max(0, Math.abs(x-16)-7.5), Math.max(0, Math.abs(y-16)-7.5));
  if (distance > 8) return [0,0,0,0];
  const d = Math.abs(x - 16);
  if (y >= 6 && y <= 25 && (d <= 1 + (y-6)*11/19 && d >= (y-13.6)*6.4/11.4 ||
      y >= 20.4 && d <= 1.6 + (y-20.4)*2.7/4.6)) {
    const t = (y-6)/19;
    return [119-42*t, 207-93*t, 255, 255];
  }
  return distance > 7 ? [80,70,69,255] : [28,22,21,255];
}
const layers = sizes.map((n, i) => {
  const stride = Math.ceil(n/32)*4;
  const data = Buffer.alloc(40 + n*n*4 + n*stride);
  [40,n,2*n].forEach((v, k) => data.writeUInt32LE(v, 4*k));
  data.writeUInt16LE(1, 12); data.writeUInt16LE(32, 14);
  data.writeUInt32LE(n*n*4, 20);
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const rgba = [0,0,0,0], pos = (n-1-y)*n+x;
    for (let a=0; a<4; a++) for (let b=0; b<4; b++)
      sample((x+(a+.5)/4)*32/n, (y+(b+.5)/4)*32/n).forEach((v,j) => rgba[j] += v/16);
    rgba.forEach((v,j) => data[40+pos*4+j] = Math.round(v));
    if (!rgba[3]) data[40+n*n*4+(n-1-y)*stride+(x>>3)] |= 128 >> (x%8);
  }
  const h = 6 + 16*i;
  header[h] = header[h+1] = n % 256;
  header.writeUInt16LE(1,h+4); header.writeUInt16LE(32,h+6);
  header.writeUInt32LE(data.length,h+8); header.writeUInt32LE(offset,h+12);
  offset += data.length;
  return data;
});
fs.writeFileSync(path.resolve(__dirname, "../settings/abreus.ico"), Buffer.concat([header,...layers]));
