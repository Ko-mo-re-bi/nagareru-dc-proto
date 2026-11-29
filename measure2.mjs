// 実時間計測: CDPで新しいタブを開き、稼働150秒の進行と実時計を測る
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = process.env.CDP_PORT || 9223;
const url = process.env.TARGET_URL || "https://ko-mo-re-bi.github.io/nagareru-dc-proto/?auto=run";

async function newTarget(u) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(u)}`, { method: "PUT" });
  return res.json();
}
const connect = (wsUrl) => new Promise((res, rej) => {
  const ws = new WebSocket(wsUrl);
  ws.onopen = () => res(ws); ws.onerror = rej;
});
let id = 0;
function send(ws, method, params = {}) {
  return new Promise((resolve) => {
    const myId = ++id;
    const onMsg = (ev) => { const m = JSON.parse(ev.data); if (m.id === myId) { ws.removeEventListener("message", onMsg); resolve(m.result); } };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
}
const ev = async (ws, expr) => (await send(ws, "Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value;

(async () => {
  const t = await newTarget(url);
  const ws = await connect(t.webSocketDebuggerUrl);
  await send(ws, "Runtime.enable");
  const started = Date.now();
  let prev = null;
  for (let i = 0; i < 45; i++) {
    await sleep(4000);
    const raw = await ev(ws, "window.__dbg ? JSON.stringify(window.__dbg()) : 'no-hook'");
    if (raw === "no-hook") { console.log("hook missing (old build?)"); break; }
    const s = JSON.parse(raw);
    console.log(`wall=${((Date.now() - started) / 1000).toFixed(1)}s sim=${s.t} elapsed=${s.elapsed?.toFixed(1)} onTime=${s.onTime} late=${s.late} q=${JSON.stringify(s.queues)} float=${s.floatAt}`);
    prev = s;
    if (s.finished) break;
  }
  console.log("TITLE:", await ev(ws, "document.title"));
  console.log("DIAG:", await ev(ws, "document.getElementById('diag') ? document.getElementById('diag').textContent : ''"));
  console.log("CLOCK:", await ev(ws, "document.getElementById('stClock') ? document.getElementById('stClock').textContent : ''"));
  ws.close();
})();
