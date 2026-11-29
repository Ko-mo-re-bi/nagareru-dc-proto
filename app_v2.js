// ながれる！配送センター v0.2 — リアルタイムUI層（core_real.js の関数を前提）
const $ = (id) => document.getElementById(id);
const state = { shiftIdx: 0, run: null, timer: null, acc: 0, last: 0, startedAt: 0, endedAt: 0, speed: 1, finished: false };

function show(name) {
  ["prep", "run", "settle"].forEach((k) => $("s-" + k).classList.toggle("on", k === name));
  $("badge").textContent = name === "prep" ? "準備" : name === "run" ? "稼働" : "精算";
}

function plan() { return { equipment: state.equipment }; }

function renderPrep() {
  const sh = $("shifts");
  sh.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chips";
  wrap.style.display = "flex";
  wrap.style.gap = "8px";
  SHIFTS.forEach((s, i) => {
    const b = document.createElement("button");
    b.textContent = s.name;
    b.className = "tiny " + (i === state.shiftIdx ? "sel" : "");
    b.style.flex = "1";
    b.onclick = () => { state.shiftIdx = i; renderPrep(); };
    wrap.appendChild(b);
  });
  sh.appendChild(wrap);

  const s = SHIFTS[state.shiftIdx];
  $("forecast").innerHTML = s.waves
    .map((w) => `<div class="row"><div><div class="name">${w.size}（量の目安）</div>
      <div class="meta">${w.tMin}〜${w.tMax}秒の間に到着</div></div><div class="meta">約${w.n}個</div></div>`)
    .join("");

  const eq = $("equip");
  eq.innerHTML = "";
  CONFIG.equipment.forEach((e) => {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `<div><div class="name">${e.name}</div><div class="meta">${e.stage}の処理 +${e.near.toFixed(1)}個/秒（近い区画）</div></div>`;
    const w = document.createElement("div");
    w.style.display = "flex";
    w.style.gap = "8px";
    [["near", "近い"], ["far", "遠い"]].forEach(([v, label]) => {
      const b = document.createElement("button");
      b.className = "tiny " + (state.equipment[e.id] === v ? "sel" : "");
      b.textContent = label;
      b.onclick = () => { state.equipment[e.id] = v; renderPrep(); };
      w.appendChild(b);
    });
    row.appendChild(w);
    eq.appendChild(row);
  });

  $("members").innerHTML = CONFIG.staff
    .map((x) => `<div class="row"><div><div class="name">${x.name}</div><div class="meta">${x.home}・${x.tag}</div></div>
      <div class="meta">${x.float ? "タップで送る" : "固定"}</div></div>`)
    .join("");
}

function startRun() {
  state.run = createRun(state.shiftIdx, plan());
  state.acc = 0; state.last = 0; state.finished = false;
  state.startedAt = performance.now();
  $("runShift").textContent = state.run.shift.name;
  $("toast").textContent = "";
  show("run");
  renderRun();
  if (state.timer) cancelAnimationFrame(state.timer);
  state.timer = requestAnimationFrame(loop);
}

function loop(ts) {
  if (!state.last) state.last = ts;
  const realDt = Math.min(0.5, (ts - state.last) / 1000);
  state.last = ts;
  if (!state.finished) {
    state.acc += realDt * state.speed;
    while (state.acc >= DT && state.run.t < RUN_SECONDS) {
      tick(state.run);
      state.acc -= DT;
    }
    renderRun();
    if (state.run.t >= RUN_SECONDS) {
      state.finished = true;
      state.endedAt = performance.now();
      setTimeout(renderSettle, 350);
      return;
    }
  }
  state.timer = requestAnimationFrame(loop);
}

function renderRun() {
  const r = state.run;
  state.prevQ = state.prevQ || {};
  const left = Math.max(0, RUN_SECONDS - r.t);
  $("runClock").textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
  $("timeFill").style.width = `${(r.t / RUN_SECONDS) * 100}%`;
  $("runOnTime").textContent = r.onTime;
  $("runLate").textContent = r.late;

  const cap = rates(r);
  const wrap = $("stages");
  wrap.innerHTML = "";
  STAGES.forEach((st) => {
    const q = r.queues[st];
    const c = cap[st];
    const over = q > c * 6; // 6秒分以上の滞留で警告
    const el = document.createElement("div");
    el.className = "stage" + (over ? " hot" : "");
    el.innerHTML = `<div class="row"><div><div class="name">${st}</div>
        <div class="meta">処理 ${c.toFixed(1)}個/秒｜タップで応援</div></div>
        <div class="q">${q}</div></div>
      <div class="bar ${over ? "over" : ""}"><i style="width:${Math.min(100, (q / Math.max(1, c * 10)) * 100)}%"></i></div>`;
    const prev = state.prevQ[st];
    if (prev !== undefined && prev - q >= 4) {
      el.classList.add("flash");
      const n = prev - q;
      $("toast").textContent = `${st}が${n}個はけた`;
      setTimeout(() => el.classList.remove("flash"), 700);
    }
    state.prevQ[st] = q;
    el.onclick = () => {
      const ok = sendFloat(r, st);
      if (ok) {
        $("toast").textContent = `${st}へ応援を送りました（到着 ${CONFIG.travelSeconds.toFixed(1)}秒）`;
        renderRun();
      } else {
        $("toast").textContent = `すでに${st}にいます`;
      }
    };
    wrap.appendChild(el);
  });

  const f = faultState(r);
  state.prevQ = STAGES.reduce((acc, s) => (acc[s] = r.queues[s], acc), {});
  const nextWave = r.schedule.waves.find((w) => w.start > r.t && w.start - r.t < 6);
  const b = $("banner");
  if (f) {
    b.className = "banner warn";
    b.textContent = f.phase === "予兆" ? `${f.stage}の速度が落ちています（故障の予兆）` :
      f.phase === "故障中" ? `${f.stage}が故障中（あと${f.left.toFixed(0)}秒）` : `${f.stage}が復旧中`;
  } else if (nextWave) {
    b.className = "banner warn";
    b.textContent = `まもなく到着（${nextWave.size}・${Math.ceil(nextWave.start - r.t)}秒後）`;
  } else {
    b.className = "banner";
    b.textContent = "工程をタップすると応援を送ります（移動に2秒）";
  }

  $("floatState").textContent = r.floatTravel > 0
    ? `応援: ${r.floatAt}へ移動中 ${r.floatTravel.toFixed(1)}秒`
    : `応援: ${r.floatAt}`;
}

function renderSettle() {
  const res = finish(state.run);
  $("stOnTime").textContent = `${res.onTime}`;
  $("stLate").textContent = `${res.late}`;
  $("stUn").textContent = `${res.unshipped}`;
  $("stScore").textContent = `${res.score}`;
  $("diag").textContent = diagnoseRun(res, state.run);
  const elapsed = (state.endedAt - state.startedAt) / 1000;
  const autoMode = new URLSearchParams(location.search).get("auto") === "settle";
  $("stClock").textContent = autoMode
    ? "稼働の実測: 自動走行のため未計測（設計 150秒）"
    : `稼働の実測: ${elapsed.toFixed(1)}秒（設計 150秒）`;
  $("next").style.display = state.shiftIdx < SHIFTS.length - 1 ? "" : "none";
  show("settle");
  document.title = `DONE onTime=${res.onTime} late=${res.late} unshipped=${res.unshipped} score=${res.score} elapsed=${elapsed.toFixed(1)}`;
}

$("start").onclick = startRun;
$("retry").onclick = startRun;
$("next").onclick = () => { state.shiftIdx += 1; renderPrep(); show("prep"); };
$("reward").onclick = () => { $("rewardOut").textContent = "リワード（想定）: 反省点に「どの工程に何秒早く送れば何個変わったか」を追加表示。"; };

state.equipment = { e1: "far", e2: "far" };
state.shiftIdx = 0;

// 画面確認・自動走行用: ?auto=run / ?auto=settle / ?speed=N
const params = new URLSearchParams(location.search);
if (params.get("speed")) state.speed = Math.max(0.5, Number(params.get("speed")) || 1);
const auto = params.get("auto");
if (auto) {
  state.equipment = { e1: "near", e2: "near" };
  startRun();
  if (auto === "settle") {
    // 画面確認用: 稼働を同期で最後まで進めて精算を出す
    while (state.run.t < RUN_SECONDS) tick(state.run);
    state.endedAt = performance.now();
    state.finished = true;
    renderSettle();
  }
}
// 計測用フック（外部から状態を読む）
window.__dbg = () => ({
  t: state.run ? state.run.t : null,
  elapsed: state.startedAt ? (performance.now() - state.startedAt) / 1000 : null,
  finished: state.finished,
  onTime: state.run ? state.run.onTime : null,
  late: state.run ? state.run.late : null,
  queues: state.run ? { ...state.run.queues } : null,
  floatAt: state.run ? state.run.floatAt : null,
});

renderPrep();
if (!auto) show("prep");
