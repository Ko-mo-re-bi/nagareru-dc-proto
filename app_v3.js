// ながれる！配送センター v0.3 — 2DフロアUI層（core_real.js + floor.js）
const $ = (id) => document.getElementById(id);
const S = { shiftIdx: 0, equipment: { e1: "far", e2: "far" }, run: null, floor: null, raf: null, acc: 0, last: 0, startedAt: 0, endedAt: 0, finished: false, speed: 1, prevQ: {}, fps: { frames: 0, t0: 0, value: 0 } };

function show(name) {
  ["prep", "run", "settle"].forEach((k) => $("s-" + k).classList.toggle("on", k === name));
  $("badge").textContent = name === "prep" ? "準備" : name === "run" ? "稼働" : "精算";
}

function renderPrep() {
  const sh = $("shifts"); sh.innerHTML = "";
  const wrap = document.createElement("div"); wrap.style.display = "flex"; wrap.style.gap = "8px";
  SHIFTS.forEach((s, i) => {
    const b = document.createElement("button");
    b.className = "tiny " + (i === S.shiftIdx ? "sel" : "");
    b.style.flex = "1"; b.textContent = s.name;
    b.onclick = () => { S.shiftIdx = i; renderPrep(); };
    wrap.appendChild(b);
  });
  sh.appendChild(wrap);

  const s = SHIFTS[S.shiftIdx];
  $("forecast").innerHTML = s.waves.map((w) =>
    `<div class="row"><div><div class="name">${w.size}（量の目安）</div>
     <div class="meta">${w.tMin}〜${w.tMax}秒の間に到着</div></div><div class="meta">約${w.n}個</div></div>`).join("");

  const eq = $("equip"); eq.innerHTML = "";
  CONFIG.equipment.forEach((e) => {
    const row = document.createElement("div"); row.className = "row";
    row.innerHTML = `<div><div class="name">${e.name}</div><div class="meta">${e.stage} +${e.near.toFixed(1)}個/秒（近い区画）</div></div>`;
    const w = document.createElement("div"); w.style.display = "flex"; w.style.gap = "8px";
    [["near", "近い"], ["far", "遠い"]].forEach(([v, label]) => {
      const b = document.createElement("button");
      b.className = "tiny " + (S.equipment[e.id] === v ? "sel" : "");
      b.textContent = label;
      b.onclick = () => { S.equipment[e.id] = v; renderPrep(); };
      w.appendChild(b);
    });
    row.appendChild(w); eq.appendChild(row);
  });
}

function startRun() {
  S.run = createRun(S.shiftIdx, { equipment: S.equipment });
  show("run");                 // 先に表示してからキャンバスを測る（非表示時は幅0になる）
  S.floor = createFloor($("floor"));
  resizeFloor(S.floor);
  S.acc = 0; S.last = 0; S.finished = false; S.prevQ = {};
  S.startedAt = performance.now();
  S.fps = { frames: 0, t0: performance.now(), value: 0 };
  $("runShift").textContent = S.run.shift.name;
  $("toast").textContent = "";
  buildStrip();
  renderRun();
  if (S.raf) cancelAnimationFrame(S.raf);
  S.raf = requestAnimationFrame(loop);
}

function buildStrip() {
  const strip = $("strip"); strip.innerHTML = "";
  STAGES.forEach((st) => {
    const b = document.createElement("button");
    b.dataset.stage = st;
    b.innerHTML = `${st}<b id="q-${st}">0</b>`;
    b.onclick = () => tapStage(st);
    strip.appendChild(b);
  });
}

function tapStage(st) {
  if (!S.run) return;
  if (sendFloat(S.run, st)) {
    $("toast").textContent = `${st}へ応援を送りました（到着 ${CONFIG.travelSeconds.toFixed(1)}秒）`;
  } else {
    $("toast").textContent = `すでに${st}にいます`;
  }
}

function loop(ts) {
  if (!S.last) S.last = ts;
  const realDt = Math.min(0.5, (ts - S.last) / 1000);
  S.last = ts;
  if (S.floor && S.floor.geo.w < 10) resizeFloor(S.floor); // 幅0で作られた場合の保険
  if (!S.finished) {
    S.acc += realDt * S.speed;
    while (S.acc >= DT && S.run.t < RUN_SECONDS) { tick(S.run); S.acc -= DT; }
    const cap = rates(S.run);
    updateFloor(S.floor, S.run, realDt, cap);
    drawFloor(S.floor, S.run, cap);
    renderRun();
    // FPS計測（描画の負荷確認用）
    S.fps.frames += 1;
    if (ts - S.fps.t0 > 1000) { S.fps.value = Math.round((S.fps.frames * 1000) / (ts - S.fps.t0)); S.fps.frames = 0; S.fps.t0 = ts; }
    if (S.run.t >= RUN_SECONDS) {
      S.finished = true; S.endedAt = performance.now();
      setTimeout(renderSettle, 300);
      return;
    }
  }
  S.raf = requestAnimationFrame(loop);
}

function renderRun() {
  const r = S.run;
  const left = Math.max(0, RUN_SECONDS - r.t);
  $("runClock").textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
  $("timeFill").style.width = `${(r.t / RUN_SECONDS) * 100}%`;
  $("runOnTime").textContent = r.onTime;
  $("runLate").textContent = r.late;
  STAGES.forEach((st) => { const el = $("q-" + st); if (el) el.textContent = r.queues[st]; });

  const f = faultState(r);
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
    b.textContent = "フロアか下のボタンをタップすると応援を送ります（移動に2秒）";
  }

  $("floatStateText") && ($("floatStateText").textContent = `応援: ${r.floatAt}`);
}

function renderSettle() {
  const res = finish(S.run);
  $("stOnTime").textContent = `${res.onTime}`;
  $("stLate").textContent = `${res.late}`;
  $("stUn").textContent = `${res.unshipped}`;
  $("stScore").textContent = `${res.score}`;
  $("diag").textContent = diagnoseRun(res, S.run);
  const autoMode = new URLSearchParams(location.search).get("auto") === "settle";
  $("stClock").textContent = autoMode ? "稼働の実測: 自動走行のため未計測（設計 150秒）"
    : `稼働の実測: ${((S.endedAt - S.startedAt) / 1000).toFixed(1)}秒（設計 150秒）｜描画 ${S.fps.value}fps`;
  $("next").style.display = S.shiftIdx < SHIFTS.length - 1 ? "" : "none";
  show("settle");
  document.title = `DONE onTime=${res.onTime} late=${res.late} unshipped=${res.unshipped} score=${res.score} fps=${S.fps.value}`;
}

// フロアのタップ → レーンのY位置で工程を決める
function onFloorTap(ev) {
  if (!S.run) return;
  const rect = $("floor").getBoundingClientRect();
  const y = ev.clientY - rect.top;
  let idx = 0, best = 1e9;
  S.floor.geo.lanes.forEach((lane, i) => {
    const d = Math.abs(y - (lane.y + S.floor.geo.laneH / 2));
    if (d < best) { best = d; idx = i; }
  });
  tapStage(STAGES[idx]);
}

document.addEventListener("DOMContentLoaded", () => {
  $("start").onclick = startRun;
  $("retry").onclick = startRun;
  $("next").onclick = () => { S.shiftIdx += 1; renderPrep(); show("prep"); };
  $("reward").onclick = () => { $("rewardOut").textContent = "リワード（想定）: 反省点に「どの工程に何秒早く送れば何個変わったか」を追加表示。"; };
  $("floor").addEventListener("click", onFloorTap);
  window.addEventListener("resize", () => { if (S.floor) { resizeFloor(S.floor); } });

  const params = new URLSearchParams(location.search);
  if (params.get("speed")) S.speed = Math.max(0.5, Number(params.get("speed")) || 1);
  const auto = params.get("auto");
  if (auto) {
    S.equipment = { e1: "near", e2: "near" };
    startRun();
    if (auto === "settle") {
      while (S.run.t < RUN_SECONDS) tick(S.run);
      const cap = rates(S.run);
      updateFloor(S.floor, S.run, 0.016, cap);
      drawFloor(S.floor, S.run, cap);
      S.finished = true; S.endedAt = performance.now();
      renderSettle();
    }
  } else {
    renderPrep();
    show("prep");
  }

  window.__dbg = () => ({
    t: S.run ? S.run.t : null,
    elapsed: S.startedAt ? (performance.now() - S.startedAt) / 1000 : null,
    finished: S.finished, onTime: S.run ? S.run.onTime : null, late: S.run ? S.run.late : null,
    queues: S.run ? { ...S.run.queues } : null, fps: S.fps.value,
  });
});
