// ながれる！配送センター v0.4 — 案B（方式選択）＋設備投資
// 4工程: 入荷 → 仕分け → 梱包(検品) → 出荷(積込)
// プレイヤーの判断: 準備で「摘み方」「検品」「設備」/ 稼働中に「切替（2回まで）」「応援」「優先便の枠」

export const STAGES = ["入荷", "仕分け", "梱包", "出荷"];
export const DT = 0.1;
export const RUN_SECONDS = 150;

export const MODES = {
  pick: {
    single: { name: "シングル", rate: 0.78, error: 0.02, waveRelease: false, note: "1注文ずつ。遅いが混ざらない" },
    batch: { name: "バッチ", rate: 1.15, error: 0.12, waveRelease: false, note: "まとめ摘み。速いが混入する" },
    wave: { name: "ウェーブ", rate: 0.95, error: 0.06, waveRelease: true, note: "便単位で解放。揃うが解放待ちが出る" },
  },
  inspect: {
    normal: { name: "通常検品", rateMul: 1.0, catchRate: 0.25, note: "速いが疑義を見逃す" },
    extra: { name: "追加検品", rateMul: 0.62, catchRate: 0.92, note: "遅いが止められる" },
  },
};

export const EQUIPMENT = {
  none: { name: "なし", cost: 0, sortMul: 1.0, catchBonus: 0, note: "人手のみ" },
  dps: { name: "DPS（棚ランプ）", cost: 1, sortMul: 1.22, catchBonus: 0, note: "摘み違いが減る（速度+22%）" },
  das: { name: "DAS（仕分けランプ）", cost: 1, sortMul: 1.0, dasMul: 1.35, catchBonus: 0, note: "振り分けが速い（仕分け+35%）" },
  weight: { name: "重量検品", cost: 1, sortMul: 1.0, catchBonus: 0.35, note: "疑義の検出力+35%" },
};
export const BUDGET = 1; // 設計例: 設備は1つだけ買える

export const CONFIG = {
  baseRate: { 入荷: 2.4, 仕分け: 0.6, 梱包: 1.6, 出荷: 1.3 },
  staffHomeBonus: 0.3,
  floatRate: 0.45,
  travelSeconds: 2.0,
  staff: [
    { id: "s1", name: "佐野", home: "入荷", tag: "荷受けが早い" },
    { id: "s2", name: "三上", home: "仕分け", tag: "検品が得意" },
    { id: "s3", name: "小田", home: "梱包", tag: "梱包が早い" },
    { id: "s4", name: "林", home: "出荷", tag: "どこでも応援", float: true },
  ],
  score: { onTime: 10, recovered: 3, misShip: 80 },
  modeSwitchLimit: 2, // 稼働中の方式切替は2回
  bays: 2,
};

// シフト: 便（トラック出発）と注文の波
export const SHIFTS = [
  {
    id: 1, name: "第1シフト 朝", seed: 4101,
    trucks: [{ at: 55, name: "便A" }, { at: 100, name: "便B" }, { at: 145, name: "便C" }],
    waves: [
      { start: 6, end: 26, n: 70, size: "中", suspect: 4 },
      { start: 60, end: 80, n: 60, size: "少", suspect: 3 },
      { start: 104, end: 126, n: 70, size: "中", suspect: 4 },
    ],
    fault: { stage: "梱包", tMin: 70, tMax: 95 },
  },
  {
    id: 2, name: "第2シフト 昼", seed: 4202,
    trucks: [{ at: 50, name: "便A" }, { at: 92, name: "便B" }, { at: 138, name: "便C" }],
    waves: [
      { start: 4, end: 24, n: 80, size: "多", suspect: 5 },
      { start: 58, end: 78, n: 60, size: "中", suspect: 3 },
      { start: 102, end: 124, n: 50, size: "少", suspect: 3 },
    ],
    fault: { stage: "仕分け", tMin: 65, tMax: 90 },
  },
  {
    id: 3, name: "第3シフト 夕", seed: 4303,
    trucks: [{ at: 55, name: "便A" }, { at: 95, name: "便B" }, { at: 140, name: "便C" }],
    waves: [
      { start: 8, end: 28, n: 65, size: "中", suspect: 4 },
      { start: 52, end: 72, n: 75, size: "多", suspect: 4 },
      { start: 100, end: 122, n: 70, size: "多", suspect: 4 },
    ],
    fault: { stage: "出荷", tMin: 60, tMax: 85 },
  },
];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSchedule(shift) {
  const rnd = mulberry32(shift.seed);
  const waves = shift.waves.map((w) => {
    const start = w.start + rnd() * 6;
    const gap = (w.end - w.start) / w.n;
    return { ...w, start, gap, suspectAt: new Set(pickSuspect(rnd, w.n, w.suspect)) };
  });
  const faultAt = shift.fault.tMin + rnd() * (shift.fault.tMax - shift.fault.tMin);
  return { waves, fault: { stage: shift.fault.stage, at: faultAt, taper: 3, dur: 8 }, rnd };
}

function pickSuspect(rnd, n, count) {
  const out = new Set();
  while (out.size < count) out.add(Math.floor(rnd() * n));
  return [...out];
}

export function createRun(shiftIndex, plan) {
  const shift = SHIFTS[shiftIndex];
  const sched = buildSchedule(shift);
  return {
    shiftIndex, shift, sched, plan,
    t: 0,
    orderSeq: 0,
    orders: [],           // {id, stage, due(便), suspect, caught, misShipped, shippedAt}
    queues: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    carry: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    floatAt: "出荷", floatTravel: 0,
    waveIdx: 0, pending: 0, pendingGap: 0, started: false, waveClock: 0,
    modeSwitches: 0,
    truckIdx: 0, trucks: shift.trucks.map((t) => ({ ...t, loaded: 0, late: 0 })),
    priorityTruck: null,
    counts: { onTime: 0, recovered: 0, unshipped: 0, misShip: 0, caught: 0, heldBack: 0 },
    log: [],
  };
}

export function modeOf(run) { return MODES.pick[run.plan.pick]; }
export function inspectOf(run) { return MODES.inspect[run.plan.inspect]; }
export function equipOf(run) { return EQUIPMENT[run.plan.equipment] || EQUIPMENT.none; }

export function rates(run) {
  const cap = { ...CONFIG.baseRate };
  for (const s of CONFIG.staff) {
    if (s.float) { if (run.floatTravel <= 0) cap[run.floatAt] += CONFIG.floatRate; }
    else cap[s.home] += CONFIG.staffHomeBonus;
  }
  const eq = equipOf(run);
  const pick = modeOf(run);
  if (pick.waveRelease) {
    const nextTruck = run.trucks[run.truckIdx];
    const open = nextTruck && nextTruck.at - run.t <= 30;
    if (!open) cap["入荷"] = 0; // ウェーブは便に合わせて解放する
  }
  // 仕分け＝摘み。方式の速度、DPS/DASの効果
  cap["仕分け"] *= pick.rate;
  cap["仕分け"] *= eq.sortMul;
  if (run.plan.equipment === "das") cap["仕分け"] *= eq.dasMul;
  // 梱包＝検品。追加検品は遅い
  cap["梱包"] *= inspectOf(run).rateMul;
  // 故障
  const f = run.sched.fault;
  const dt = run.t - f.at;
  if (dt >= -f.taper && dt < 0) cap[f.stage] *= 0.85;
  else if (dt >= 0 && dt < f.dur) cap[f.stage] *= 0.5;
  return cap;
}

export function faultState(run) {
  const f = run.sched.fault;
  const dt = run.t - f.at;
  if (dt >= -f.taper && dt < 0) return { stage: f.stage, phase: "予兆", left: -dt };
  if (dt >= 0 && dt < f.dur) return { stage: f.stage, phase: "故障中", left: f.dur - dt };
  if (dt >= f.dur && dt < f.dur + 4) return { stage: f.stage, phase: "復旧", left: f.dur + 4 - dt };
  return null;
}

export function sendFloat(run, stage) {
  if (stage === run.floatAt && run.floatTravel <= 0) return false;
  run.floatAt = stage;
  run.floatTravel = CONFIG.travelSeconds;
  run.log.push({ t: run.t, action: "send", stage });
  return true;
}

export function switchMode(run, kind, value) {
  if (run.modeSwitches >= CONFIG.modeSwitchLimit) return false;
  if (run.plan[kind] === value) return false;
  run.plan[kind] = value;
  run.modeSwitches += 1;
  run.log.push({ t: run.t, action: "switch", kind, value });
  return true;
}

export function setPriorityTruck(run, idx) {
  run.priorityTruck = idx;
  run.log.push({ t: run.t, action: "priority", idx });
}

export function currentTruck(run) {
  return run.trucks[run.truckIdx] || null;
}

export function tick(run) {
  if (run.t >= RUN_SECONDS) return;
  run.t = Math.round((run.t + DT) * 10) / 10;
  const dt = DT;
  if (run.floatTravel > 0) run.floatTravel = Math.max(0, run.floatTravel - dt);

  // 便の出発
  const truck = currentTruck(run);
  if (truck && run.t >= truck.at) {
    // 出荷待ちの荷を積む（間に合った分）
    const loaded = run.orders.filter((o) => o.stage === "出荷" && o.due === truck.name);
    loaded.forEach((o) => {
      o.stage = "shipped"; o.shippedAt = run.t;
      run.counts.onTime += 1;
      if (o.suspect && !o.caught) run.counts.misShip += 1;
    });
    run.queues["出荷"] = Math.max(0, run.queues["出荷"] - loaded.length);
    // 残りは次便へ（遅れ回収）
    const left = run.orders.filter((o) => o.stage !== "shipped" && o.stage !== "lost");
    run.truckIdx += 1;
    const next = currentTruck(run);
    if (next) {
      left.forEach((o) => { if (o.due === truck.name) o.due = next.name; });
    } else {
      left.forEach((o) => { if (o.due === truck.name) { o.stage = "lost"; } });
      const lost = run.orders.filter((o) => o.stage === "lost").length;
      run.counts.unshipped = lost;
    }
  }

  // 入荷（注文の発注）
  const w = run.sched.waves[run.waveIdx];
  if (w) {
    if (!run.started && run.t >= w.start) { run.started = true; run.pending = w.n; run.pendingGap = 0; }
    if (run.started && run.pending > 0) {
      run.pendingGap -= dt;
      if (run.pendingGap <= 0) {
        const idxInWave = w.n - run.pending;
        run.pending -= 1;
        const dueIdx = Math.min(run.trucks.length - 1, Math.max(run.truckIdx, 0));
        run.orders.push({
          id: ++run.orderSeq, stage: "入荷", due: run.trucks[dueIdx].name,
          suspect: w.suspectAt.has(idxInWave), caught: false,
        });
        run.queues["入荷"] += 1;
        run.pendingGap = w.gap;
      }
    }
    if (run.started && run.pending === 0) { run.waveIdx += 1; run.started = false; }
  }

  const cap = rates(run);
  for (let i = 0; i < STAGES.length - 1; i++) { // 出荷は便で積むまで保持する
    const st = STAGES[i];
    run.carry[st] += cap[st] * dt;
    let move = Math.floor(run.carry[st]);
    if (move <= 0) continue;
    move = Math.min(move, run.queues[st]);
    if (move <= 0) continue;
    run.carry[st] -= move;
    run.queues[st] -= move;

    const inStage = run.orders.filter((o) => o.stage === st);
    const slice = inStage.slice(0, move);
    for (const o of slice) {
      if (st === "梱包") {
        // 検品: 疑義の検出
        const eq = equipOf(run);
        const ins = inspectOf(run);
        const catchRate = Math.min(0.98, ins.catchRate + (run.plan.equipment === "weight" ? eq.catchBonus : 0));
        if (o.suspect && !o.caught) {
          // 疑義を見つけたら手戻り（時間を食う）＝その場で止める
          if (mulberry32((o.id * 7919) ^ 13)() < catchRate) {
            o.caught = true;
            run.counts.caught += 1;
            run.counts.heldBack += 1;
            o.stage = "仕分け"; // 手戻り
            run.queues["仕分け"] += 1;
            continue;
          }
        }
        o.stage = "出荷"; run.queues["出荷"] += 1;
      } else {
        const nxt = STAGES[i + 1];
        o.stage = nxt; run.queues[nxt] += 1;
      }
    }
  }
}

export function finish(run) {
  const shipped = run.orders.filter((o) => o.stage === "shipped");
  const unshipped = run.orders.filter((o) => o.stage !== "shipped").length;
  const onTime = run.counts.onTime + run.counts.recovered;
  const score = onTime * CONFIG.score.onTime - unshipped * CONFIG.score.recovered - run.counts.misShip * CONFIG.score.misShip;
  return {
    shift: run.shift.name,
    onTime, misShip: run.counts.misShip, caught: run.counts.caught,
    unshipped, total: run.orders.length, score,
    heldBack: run.counts.heldBack,
    log: run.log,
  };
}

export function diagnoseRun(result, run) {
  const parts = [];
  parts.push(`摘み方${modeOf(run).name}・${inspectOf(run).name}・設備${equipOf(run).name}`);
  if (result.misShip > 0) parts.push(`誤出荷${result.misShip}件（検品で止めたのは${result.caught}件）`);
  if (result.unshipped > 0) parts.push(`未出荷${result.unshipped}件`);
  const sw = run.log.filter((x) => x.action === "switch").length;
  parts.push(`稼働中の切替${sw}回`);
  return parts.join("。") + "。";
}

// ---- 検証用ポリシー ----
export function planOf(pick, inspect, equipment) {
  return { pick, inspect, equipment };
}

export function runToEnd(shiftIndex, plan, policy) {
  const run = createRun(shiftIndex, plan);
  let last = -99;
  while (run.t < RUN_SECONDS) {
    if (policy && run.t - last >= 0.5) { policy(run); last = run.t; }
    tick(run);
  }
  return { run, result: finish(run) };
}
