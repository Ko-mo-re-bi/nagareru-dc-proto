// レイアウト計測: 画面内に収まっているか（DOMで判定。画像判定より確実）
const PORT = process.env.CDP_PORT || 9223;
const url = process.env.TARGET_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
const ws = await new Promise((res, rej) => { const w = new WebSocket(t.webSocketDebuggerUrl); w.onopen = () => res(w); w.onerror = rej; });
let id = 0;
const send = (method, params = {}) => new Promise((resolve) => {
  const myId = ++id;
  const onMsg = (ev) => { const m = JSON.parse(ev.data); if (m.id === myId) { ws.removeEventListener("message", onMsg); resolve(m.result); } };
  ws.addEventListener("message", onMsg);
  ws.send(JSON.stringify({ id: myId, method, params }));
});
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(4000);
const expr = `(() => {
  const strip = document.getElementById('strip');
  const legend = document.querySelector('.legend');
  const canvas = document.getElementById('floor');
  const r = (el) => el ? Math.round(el.getBoundingClientRect().bottom) : null;
  return JSON.stringify({
    vh: window.innerHeight,
    scrollH: document.documentElement.scrollHeight,
    canvasBottom: r(canvas), legendBottom: r(legend), stripBottom: r(strip),
    fps: window.__dbg ? window.__dbg().fps : null
  });
})()`;
const out = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
console.log(out.result.value);
ws.close();
