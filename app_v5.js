// ながれる！配送センター v0.5 — 4人の配置UI（みなと便）
const $ = (id) => document.getElementById(id);
const S = {
  shiftIdx: 0,
  plan: defaultPlan(),
  run: null, floor: null, raf: null, acc: 0, last: 0,
  startedAt: 0, endedAt: 0, finished: false, speed: 1,
  fps: { frames: 0, t0: 0, value: 0 },
  selected: null,
};

function show(name) {
  ["prep", "run", "settle"].forEach((k) => $("s-" + k).classList.toggle("on", k === name));
  $("badge").textContent = name === "prep" ? "準備" : name === "run" ? "稼働" : "精算";
}

function chipRow(items, current, onPick) {
  const wrap = document.createElement("div");
  wrap.style.display = "flex"; wrap.style.gap = "6px"; wrap.style.flexWrap = "wrap";
  items.forEach(([value, label, note]) => {
    const b = document.createElement("button");
    b.className = "tiny " + (current === value ? "sel" : "");
    b.style.flex = "1 1 46%";
    b.innerHTML = `${label}${note ? `<small style="display:block;font-size:11px;color:#585851;font-weight:400">${note}</small>` : ""}`;
    b.onclick = () => onPick(value);
    wrap.appendChild(b);
  });
  return wrap;
}

function renderPrep() {
  const sh0 = SHIFTS[S.shiftIdx];
  const box = $("shifts"); box.innerHTML = "";
  const row = document.createElement("div"); row.style.display = "flex"; row.style.gap = "8px";
  SHIFTS.forEach((s, i) => {
    const b = document.createElement("button");
    b.className = "tiny " + (i === S.shiftIdx ? "sel" : ""); b.style.flex = "1";
    b.textContent = s.name.replace(/（.*）/, "");
    b.onclick = () => { S.shiftIdx = i; renderPrep(); };
    row.appendChild(b);
  });
  box.appendChild(row);

  $("forecast").innerHTML = sh0.waves.map((w) =>
    `<div class="row"><div><div class="name">${w.size}（疑義${w.suspect}件の見込み）</div>
     <div class="meta">${w.start}〜${w.end}秒の間に到着</div></div><div class="meta">約${w.n}個</div></div>`).join("")
    + `<div class="row"><div class="name">便</div><div class="meta">${sh0.trucks.map((t) => `${t.name} ${t.at}秒`).join(" / ")}</div></div>`;

  // 4人の配置: 各人に4工程のボタン
  const sa = $("staffAssign"); sa.innerHTML = "";
  STAFF.forEach((p) => {
    const line = document.createElement("div");
    line.style.marginBottom = "8px";
    const head = document.createElement("div");
    head.className = "row";
    head.innerHTML = `<span class="name">${p.name}（${p.role}）</span><span class="meta">${S.plan.assign[p.id]}</span>`;
    line.appendChild(head);
    const btns = document.createElement("div");
    btns.style.display = "flex"; btns.style.gap = "4px";
    STAGES.forEach((st) => {
      const b = document.createElement("button");
      b.className = "tiny " + (S.plan.assign[p.id] === st ? "sel" : "");
      b.style.flex = "1"; b.textContent = st;
      b.onclick = () => { S.plan.assign[p.id] = st; renderPrep(); };
      btns.appendChild(b);
    });
    line.appendChild(btns);
    const note = document.createElement("div");
    note.className = "meta"; note.style.fontSize = "11px";
    note.textContent = p.note;
    line.appendChild(note);
    sa.appendChild(line);
  });

  const pm = $("pickModes"); pm.innerHTML = "";
  pm.appendChild(chipRow(Object.entries(MODES.pick).map(([k, v]) => [k, v.name, v.note]), S.plan.pick,
    (v) => { S.plan.pick = v; renderPrep(); }));

  const im = $("inspectModes"); im.innerHTML = "";
  im.appendChild(chipRow(Object.entries(MODES.inspect).map(([k, v]) => [k, v.name, v.note]), S.plan.inspect,
    (v) => { S.plan.inspect = v; renderPrep(); }));

  const ep = $("equipPick"); ep.innerHTML = "";
  ep.appendChild(chipRow(Object.entries(EQUIPMENT).map(([k, v]) => [k, v.name, v.note]), S.plan.equipment,
    (v) => { S.plan.equipment = v; renderPrep(); }));
}

function startRun() {
  S.run = createRun(S.shiftIdx, { ...S.plan, assign: { ...S.plan.assign } });
  show("run");
  S.floor = createFloor($("floor"));
  resizeFloor(S.floor);
  S.acc = 0; S.last = 0; S.finished = false; S.selected = null;
  S.startedAt = performance.now();
  S.fps = { frames: 0, t0: performance.now(), value: 0 };
  $("runShift").textContent = S.run.shift.name;
  $("toast").textContent = "";
  buildStrip(); buildStaffStrip(); buildModeButtons();
  renderRun();
  if (S.raf) cancelAnimationFrame(S.raf);
  S.raf = requestAnimationFrame(loop);
}

function buildStrip() {
  const strip = $("strip"); strip.innerHTML = "";
  STAGES.forEach((st) => {
    const b = document.createElement("button");
    b.innerHTML = `${st}<b id="q-${st}">0</b>`;
    b.onclick = () => tapStage(st);
    strip.appendChild(b);
  });
}

function buildStaffStrip() {
  const box = $("staffStrip"); box.innerHTML = "";
  STAFF.forEach((p) => {
    const b = document.createElement("button");
    b.id = "st-" + p.id;
    b.innerHTML = `${p.name}<small style="display:block;font-size:10px;font-weight:400">${S.run.plan.assign[p.id]}</small>`;
    b.onclick = () => {
      S.selected = S.selected === p.id ? null : p.id;
      toast(S.selected ? `${p.name}をどこへ置きますか？ 下の工程をタップ` : "選択を解除しました");
      paintStaffStrip();
    };
    box.appendChild(b);
  });
}

function paintStaffStrip() {
  STAFF.forEach((p) => {
    const b = $("st-" + p.id);
    if (!b) return;
    b.className = "tiny " + (S.selected === p.id ? "sel" : "");
    const moving = (S.run.traveling[p.id] || 0) > 0;
    b.innerHTML = `${p.name}<small style="display:block;font-size:10px;font-weight:400">${moving ? "移動中" : S.run.plan.assign[p.id]}</small>`;
  });
}

function buildModeButtons() {
  const box = $("modeBtns"); box.innerHTML = "";
  const mk = (label, fn) => {
    const b = document.createElement("button");
    b.className = "tiny"; b.textContent = label; b.onclick = fn;
    box.appendChild(b);
  };
  mk("摘み方を切替", () => {
    const order = ["single", "batch", "wave"];
    const next = order[(order.indexOf(S.run.plan.pick) + 1) % order.length];
    S.run.plan.pick = next;
    toast(`摘み方→${MODES.pick[next].name}（変更は即時・回数制限なし）`);
    renderRun();
  });
  mk("検品を切替", () => {
    const next = S.run.plan.inspect === "normal" ? "extra" : "normal";
    S.run.plan.inspect = next;
    toast(`検品→${MODES.inspect[next].name}`);
    renderRun();
  });
  mk("人を戻す", () => {
    const d = defaultPlan().assign;
    STAFF.forEach((p) => { if (S.run.plan.assign[p.id] !== d[p.id]) moveStaff(S.run, p.id, d[p.id]); });
    toast("初期配置に戻しました");
    paintStaffStrip();
  });
}

function toast(msg) { $("toast").textContent = msg; }

function tapStage(stage) {
  if (!S.run) return;
  if (!S.selected) { toast("先に人をタップしてください"); return; }
  const p = STAFF.find((x) => x.id === S.selected);
  if (moveStaff(S.run, S.selected, stage)) toast(`${p.name}を${stage}へ（移動1.6秒）`);
  else toast(`${p.name}はすでに${stage}にいます`);
  paintStaffStrip();
  S.selected = null;
}

function loop(ts) {
  if (!S.last) S.last = ts;
  const realDt = Math.min(0.5, (ts - S.last) / 1000);
  S.last = ts;
  if (S.floor && S.floor.geo.w < 10) resizeFloor(S.floor);
  if (!S.finished) {
    S.acc += realDt * S.speed;
    while (S.acc >= DT && S.run.t < RUN_SECONDS) { tick(S.run); S.acc -= DT; }
    const cap = rates(S.run);
    updateFloor(S.floor, S.run, realDt, cap);
    drawFloor(S.floor, S.run, cap);
    renderRun();
    S.fps.frames += 1;
    if (ts - S.fps.t0 > 1000) { S.fps.value = Math.round((S.fps.frames * 1000) / (ts - S.fps.t0)); S.fps.frames = 0; S.fps.t0 = ts; }
    if (S.run.t >= RUN_SECONDS) { S.finished = true; S.endedAt = performance.now(); setTimeout(renderSettle, 300); return; }
  }
  S.raf = requestAnimationFrame(loop);
}

function renderRun() {
  const r = S.run;
  const left = Math.max(0, RUN_SECONDS - r.t);
  $("runClock").textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
  $("timeFill").style.width = `${(r.t / RUN_SECONDS) * 100}%`;
  $("runOnTime").textContent = r.counts.onTime;
  $("runMis").textContent = r.counts.misShip;
  $("runFaces").textContent = `${Math.round(r.faces * 100)}%`;
  STAGES.forEach((st) => { const el = $("q-" + st); if (el) el.textContent = r.queues[st]; });
  const tr = r.trucks[r.truckIdx];
  $("truckLabel").textContent = tr ? `次の便 ${tr.name}` : "便は出発済み";
  $("truckClock").textContent = tr ? `${Math.max(0, Math.ceil(tr.at - r.t))}秒` : "--";
  $("pickNow").textContent = MODES.pick[r.plan.pick].name;
  $("inspectNow").textContent = MODES.inspect[r.plan.inspect].name;

  const f = faultState(r);
  const b = $("banner");
  if (f) {
    b.className = "banner warn";
    b.textContent = f.phase === "予兆" ? `${f.stage}の速度が落ちています（故障の予兆）` :
      f.phase === "故障中" ? `${f.stage}が故障中（あと${f.left.toFixed(0)}秒）` : `${f.stage}が復旧中`;
  } else if (r.plan.assign.toko !== "仕分け" && r.faces < 0.9) {
    b.className = "banner warn";
    b.textContent = `手前の棚が痩せています（${Math.round(r.faces * 100)}%）。透子を仕分けに置くと戻ります`;
  } else {
    b.className = "banner";
    b.textContent = "人をタップ→工程をタップで配置。便の締切は止まりません";
  }
  paintStaffStrip();
}

function renderSettle() {
  const res = finish(S.run);
  const diag = diagnose(S.run, res);
  $("stOnTime").textContent = `${res.onTime}`;
  $("stMis").textContent = `${res.misShip}`;
  $("stCaught").textContent = `${res.caught}`;
  $("stUn").textContent = `${res.unshipped}`;
  $("stLate").textContent = `${res.shipped - res.onTime}`;
  $("stScore").textContent = `${res.score}`;
  $("stFaces").textContent = `${res.facesDownSec}秒`;
  const worst = Object.entries(res.peak).sort((a, b) => b[1] - a[1])[0];
  $("stWorst").textContent = `${worst[0]}（最大${worst[1]}件）`;
  $("diag").textContent = diag;
  const auto = new URLSearchParams(location.search).get("auto") === "settle";
  $("stClock").textContent = auto ? "稼働の実測: 自動走行のため未計測（設計 150秒）"
    : `稼働の実測: ${((S.endedAt - S.startedAt) / 1000).toFixed(1)}秒（設計 150秒）｜描画 ${S.fps.value}fps`;
  $("next").style.display = S.shiftIdx < SHIFTS.length - 1 ? "" : "none";
  show("settle");
  document.title = `DONE onTime=${res.onTime} mis=${res.misShip} unshipped=${res.unshipped} worst=${worst[0]} score=${res.score} fps=${S.fps.value}`;
}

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
  $("next").onclick = () => { S.shiftIdx = Math.min(SHIFTS.length - 1, S.shiftIdx + 1); renderPrep(); show("prep"); };
  $("reward").onclick = () => { $("rewardOut").textContent = "リワード（想定）: 配置の前後で、どの工程の待ちが何件変わったかを追加表示。"; };
  $("floor").addEventListener("click", onFloorTap);

  const params = new URLSearchParams(location.search);
  if (params.get("speed")) S.speed = Math.max(0.5, Number(params.get("speed")) || 1);
  const auto = params.get("auto");
  if (auto) {
    if (params.get("pick")) S.plan.pick = params.get("pick");
    if (params.get("inspect")) S.plan.inspect = params.get("inspect");
    if (params.get("eq")) S.plan.equipment = params.get("eq");
    const raw = params.get("assign"); // 例: toko:仕分け,nagi:梱包
    if (raw) raw.split(",").forEach((kv) => { const [k, v] = kv.split(":"); if (S.plan.assign[k] !== undefined) S.plan.assign[k] = v; });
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
    renderPrep(); show("prep");
  }

  window.__dbg = () => ({
    t: S.run ? S.run.t : null,
    elapsed: S.startedAt ? (performance.now() - S.startedAt) / 1000 : null,
    finished: S.finished,
    onTime: S.run ? S.run.counts.onTime : null,
    mis: S.run ? S.run.counts.misShip : null,
    faces: S.run ? +S.run.faces.toFixed(2) : null,
    queues: S.run ? { ...S.run.queues } : null,
    worst: S.run ? Object.entries(S.run.peak).sort((a, b) => b[1] - a[1])[0] : null,
    fps: S.fps.value,
  });
});
