const { test } = require("node:test");
const assert = require("node:assert/strict");
const { detectDevice, layout, barShape, networkType, cpuCounter } = require("../src/desktop-bar");
const { calendarGrid, foregroundName } = require("../renderer/desktop");
const { checkConfig } = require("../src/config-check");
const studio = require("../src/theme-studio");

test("mobile chassis wins over an AC connection or desktop dock", () => {
  for (const code of [8,9,10,14,30,31,32])
    assert.equal(detectDevice({ chassis:[12,code], pcType:1, battery:false }), "notebook");
});
test("USB UPS does not turn a desktop into a notebook", () => {
  for (const code of [3,4,5,6,7,13,15,35,36])
    assert.equal(detectDevice({ chassis:code, battery:true }), "desktop");
});
test("unknown chassis uses PCSystemType, battery presence and explicit overrides", () => {
  assert.equal(detectDevice({ chassis:[null], pcType:2, battery:false }), "notebook");
  assert.equal(detectDevice({ pcType:1, battery:true }), "desktop");
  assert.equal(detectDevice({ battery:false }), "desktop");
  assert.equal(detectDevice({ battery:true }), "notebook");
  assert.equal(detectDevice({}), "unknown");
  assert.equal(detectDevice({ chassis:[10] }, "desktop"), "desktop");
  assert.equal(detectDevice({ chassis:[3] }, "notebook"), "notebook");
});
test("MacBook theme, reservation and form factor survive settings validation", () => {
  const prefs = { pillShape:"mac", deviceMode:"auto", reserveBar:true, barStyle:"dark" };
  assert.deepEqual(checkConfig(prefs, {}).invalid, []);
  assert.equal(studio.decode(studio.encode(prefs)).pillShape, "mac");
  assert.deepEqual(checkConfig({deviceMode:"phone", reserveBar:1, barStyle:"?"}, prefs).config,prefs);
});
test("menu, top and notch are independent click regions at fractional zoom", () => {
  const win = { width:1440, height:444 };
  const box = {x:490,y:0,width:220,height:165,bar:true,menu:{x:8,y:36,width:254,height:280}};
  const regions = barShape(box,1.2,win);
  assert.deepEqual(regions[1], { x:0,y:0,width:1440,height:39 });
  assert.equal(regions.length,3);
  assert.ok(regions.every(r => !(415 >= r.x && 415 < r.x+r.width && 50 < r.y+r.height)));
  assert.equal(barShape({...box, width:0},1.2,win).length,1);
  assert.deepEqual(barShape(null,1,win),[]);
});
test("negative monitor coordinates and reserved space never double the vertical offset", () => {
  const d = {bounds:{x:-1920,y:-80,width:1920,height:1080}, workArea:{x:-1920,y:-48,width:1920,height:998}};
  assert.equal(layout(d,1).y,-48);
  assert.deepEqual(layout(d,1,{x:-1920,y:-80,width:1920}),{x:-1920,y:-80,width:1920,height:370,scale:1});
  assert.ok(layout({bounds:{width:720,height:900,x:0,y:0}},1.2).scale*640 <= 720);
});
test("network excludes private loopback and links without a usable address", () => {
  const ipv4 = [{address:"192.168.1.1",internal:false}];
  assert.equal(networkType({loopback:[{address:"127.0.0.1",internal:true}]}),"offline");
  assert.equal(networkType({"Wi-Fi":ipv4}),"wifi");
  assert.equal(networkType({Ethernet:ipv4}),"wired");
});
test("CPU meter uses changes in elapsed time, not the time since boot", () => {
  const tick = cpuCounter();
  assert.equal(tick([{times:{idle:50,user:10}}]), null);
  assert.equal(tick([{times:{idle:80,user:20}}]),25);
});
test("calendar handles leap years and a month starting on Sunday", () => {
  assert.equal(calendarGrid(2024,1).filter(Boolean).length,29);
  assert.equal(calendarGrid(2026,1)[0],1);
  assert.equal(calendarGrid(2027,1).filter(Boolean).length,28);
});
test("application label uses familiar names and treats process names as data", () => {
  assert.equal(foregroundName("studio64.exe"),"Android Studio");
  assert.equal(foregroundName("chrome"),"Google Chrome");
  assert.equal(foregroundName(""),"Desktop");
  assert.equal(foregroundName("constructor"),"Constructor");
});
