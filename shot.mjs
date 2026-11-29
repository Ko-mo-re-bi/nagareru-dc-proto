// 画面キャプチャ: 指定URLを新しいタブで開き、待ってからスクショを保存
import { writeFileSync } from "node:fs";
const PORT = process.env.CDP_PORT || 9223;
const url = process.env.TARGET_URL;
const waitMs = Number(process.env.WAIT_MS || 8000);
const out = process.env.OUT || "/tmp/shot.png";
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

await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 860, deviceScaleFactor: 2, mobile: true });
await sleep(waitMs);
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.data, "base64"));
console.log("saved", out);
ws.close();
