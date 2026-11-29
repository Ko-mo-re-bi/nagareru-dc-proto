// 実時間計測: ヘッドレスChromeにCDPで接続し、稼働の進行と実時計のずれを測る
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  const res = await fetch("http://127.0.0.1:9222/json/list");
  return res.json();
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.onopen = () => resolve(ws);
    ws.onerror = (e) => reject(e);
  });
}

let id = 0;
function send(ws, method, params = {}) {
  return new Promise((resolve) => {
    const myId = ++id;
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === myId) { ws.removeEventListener("message", onMsg); resolve(m.result); }
    };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
}

const evalExpr = async (ws, expr) => {
  const r = await send(ws, "Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  return r?.result?.value;
};

(async () => {
  const list = await targets();
  const page = list.find((t) => t.type === "page" && t.url.includes("nagareru"));
  if (!page) { console.log("page not found", list.map((t) => t.url)); process.exit(1); }
  const ws = await connect(page.webSocketDebuggerUrl);
  await send(ws, "Runtime.enable");

  const t0 = Date.now();
  let last = null;
  for (let i = 0; i < 40; i++) {
    await sleep(4000);
    const d = await evalExpr(ws, "window.__dbg ? JSON.stringify(window.__dbg()) : 'no-hook'");
    if (d === "no-hook") { console.log("hook missing"); break; }
    const s = JSON.parse(d);
    last = s;
    console.log(`wall=${((Date.now() - t0) / 1000).toFixed(1)}s sim=${s.t} elapsed=${s.elapsed?.toFixed(1)} onTime=${s.onTime} late=${s.late} q=${JSON.stringify(s.queues)}`);
    if (s.finished) break;
  }
  const title = await evalExpr(ws, "document.title");
  console.log("TITLE:", title);
  ws.close();
})();
