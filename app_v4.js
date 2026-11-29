// ながれる！配送センター v0.4 — 案B（方式選択）＋設備投資のUI層
const $ = (id) => document.getElementById(id);
const S = {
  shiftIdx: 0, plan: { pick: "single", inspect: "normal", equipment: "none" },
  run: null, floor: null, raf: null, acc: 0, last: 0, startedAt: 0, endedAt: 0, finished: false, speed: 1,
  fps: { frames: 0, t0: 0, value: 0 }, selection: "pick",
};

function show(name) {
  ["prep", "run", "settle"].forEach((k) => $("s-" + k).classList.toggle("on", k === name));
  $("badge").textContent = name === "prep" ? "準備" : name === "run" ? "稼働" : "精算";
}

function btnRow(items, current, onPick) {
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
  const sh = $("shifts"); sh.innerHTML = "";
  const wrap = document.createElement("div"); wrap.style.display = "flex"; wrap.style.gap = "8px";
  SHIFTS.forEach((s, i) => {
    const b = document.createElement("button");
    b.className = "tiny " + (i === S.shiftIdx ? "sel" : ""); b.style.flex = "1";
    b.textContent = s.name; b.onclick = () => { S.shiftIdx = i; renderPrep(); };
    wrap.appendChild(b);
  });
  sh.appendChild(wrap);

  const sh0 = SHIFTS[S.shiftIdx];
  $("forecast").innerHTML = sh0.waves.map((w) =>
    `<div class="row"><div><div class="name">${w.size}（量の目安・疑義${w.suspect}件）</div>
     <div class="meta">${w.start}〜${w.end}秒の間に到着</div></div><div class="meta">約${w.n}個</div></div>`).join("")
    + `<div class="row"><div class="name">便</div><div class="meta">${sh0.trucks.map((t) => `${t.name} ${t.at}秒`).join(" / ")}</div></div>`;

  const pm = $("pickModes"); pm.innerHTML = "";
  Object.entries(MODES.pick).forEach(([k, v]) => { });
  pm.appendChild(btnRow(Object.entries(MODES.pick).map(([k, v]) => [k, v.name, v.note]), S.plan.pick, (v) => { S.plan.pick = v; renderPrep(); }));

  const im = $("inspectModes"); im.innerHTML = "";
  im.appendChild(btnRow(Object.entries(MODES.inspect).map(([k, v]) => [k, v.name, v.note]), S.plan.inspect, (v) => { S.plan.inspect = v; renderPrep(); }));

  const ep = $("equipPick"); ep.innerHTML = "";
  ep.appendChild(btnRow(Object.entries(EQUIPMENT).map(([k, v]) => [k, v.name, v.note]), S.plan.equipment, (v) => { S.plan.equipment = v; renderPrep(); }));
}

function startRun() {
  S.run = createRun(S.shiftIdx, { ...S.plan });
  show("run");
  S.floor = createFloor($("floor"));
  resizeFloor(S.floor);
  S.acc = 0; S.last = 0; S.finished = false;
  S.startedAt = performance.now();
  S.fps = { frames: 0, t0: performance.now(), value: 0 };
  $("runShift").textContent = S.run.shift.name;
  $("toast").textContent = "";
  buildStrip(); buildModeButtons();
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
    toast(switchMode(S.run, "pick", next) ? `摘み方→${MODES.pick[next].name}` : "切替の上限（2回）に達しました");
  });
  mk("検品を切替", () => {
    const next = S.run.plan.inspect === "normal" ? "extra" : "normal";
    toast(switchMode(S.run, "inspect", next) ? `検品→${MODES.inspect[next].name}` : "切替の上限（2回）に達しました");
  });
  mk("優先便に枠", () => {
    const idx = Math.min(S.run.trucks.length - 1, S.run.truckIdx + 1);
    setPriorityTruck(S.run, idx);
    toast(`${S.run.trucks[idx].name}を優先します`);
  });
}

function toast(msg) { $("toast").textContent = msg; }

function tapStage(st) {
  if (!S.run) return;
  toast(sendFloat(S.run, st) ? `${st}へ応援を送りました（到着 ${CONFIG.travelSeconds.toFixed(1)}秒）` : `すでに${st}にいます`);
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
  $("runOnTime").textContent = r.counts.onTime + r.counts.recovered;
  $("runLate").textContent = r.counts.recovered;
  $("runMis").textContent = r.counts.misShip;
  STAGES.forEach((st) => { const el = $("q-" + st); if (el) el.textContent = r.queues[st]; });
  const tr = r.trucks[r.truckIdx];
  $("truckLabel").textContent = tr ? `次の便 ${tr.name}` : "便は出発済み";
  $("truckClock").textContent = tr ? `${Math.max(0, Math.ceil(tr.at - r.t))}秒` : "--";
  $("pickNow").textContent = MODES.pick[r.plan.pick].name;
  $("inspectNow").textContent = MODES.inspect[r.plan.inspect].name;
  $("switchLeft").textContent = String(Math.max(0, CONFIG.modeSwitchLimit - r.modeSwitches));

  const f = faultState(r);
  const b = $("banner");
  if (f) {
    b.className = "banner warn";
    b.textContent = f.phase === "予兆" ? `${f.stage}の速度が落ちています（故障の予兆）` :
      f.phase === "故障中" ? `${f.stage}が故障中（あと${f.left.toFixed(0)}秒）` : `${f.stage}が復旧中`;
  } else {
    b.className = "banner";
    b.textContent = "フロアか下のボタンをタップで応援。方式は上のボタンで切替（2回まで）";
  }
}

function renderSettle() {
  const res = finish(S.run);
  $("stOnTime").textContent = `${res.onTime}`;
  $("stMis").textContent = `${res.misShip}`;
  $("stCaught").textContent = `${res.caught}`;
  $("stUn").textContent = `${res.unshipped}`;
  $("stLate").textContent = `${res.total - res.unshipped - res.onTime}`;
  $("stScore").textContent = `${res.score}`;
  $("diag").textContent = diagnoseRun(res, S.run);
  const auto = new URLSearchParams(location.search).get("auto") === "settle";
  $("stClock").textContent = auto ? "稼働の実測: 自動走行のため未計測（設計 150秒）"
    : `稼働の実測: ${((S.endedAt - S.startedAt) / 1000).toFixed(1)}秒（設計 150秒）｜描画 ${S.fps.value}fps`;
  $("next").style.display = S.shiftIdx < SHIFTS.length - 1 ? "" : "none";
  show("settle");
  document.title = `DONE onTime=${res.onTime} mis=${res.misShip} unshipped=${res.unshipped} score=${res.score} fps=${S.fps.value}`;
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
  $("next").onclick = () => { S.shiftIdx += 1; renderPrep(); show("prep"); };
  $("reward").onclick = () => { $("rewardOut").textContent = "リワード（想定）: 反省点に「どの方式が何件効いたか」を追加表示。"; };
  $("floor").addEventListener("click", onFloorTap);

  const params = new URLSearchParams(location.search);
  if (params.get("speed")) S.speed = Math.max(0.5, Number(params.get("speed")) || 1);
  const auto = params.get("auto");
  if (auto) {
    S.plan = { pick: params.get("pick") || "wave", inspect: params.get("inspect") || "extra", equipment: params.get("eq") || "das" };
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
    t: S.run ? S.run.t : null, elapsed: S.startedAt ? (performance.now() - S.startedAt) / 1000 : null,
    finished: S.finished, onTime: S.run ? S.run.counts.onTime + S.run.counts.recovered : null,
    mis: S.run ? S.run.counts.misShip : null, queues: S.run ? { ...S.run.queues } : null, fps: S.fps.value,
  });
});
