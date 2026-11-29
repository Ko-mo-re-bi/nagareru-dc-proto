// ながれる！配送センター v0.5 — 4人の配置で詰まりが変わる
// 世界観: 港町の共同配送センター「みなと便」
// 工程: 入荷 → 仕分け → 梱包(検品) → 出荷(照合・積込)

export const STAGES = ["入荷", "仕分け", "梱包", "出荷"];
export const DT = 0.1;
export const RUN_SECONDS = 150;
export const TRAVEL = 1.6;

// 4人（設計例。倍率は「その工程に置いたとき」の処理速度）
export const STAFF = [
  {
    id: "azusa", name: "梓", role: "受入リーダー", home: "入荷",
    mult: { 入荷: 1.15, 仕分け: 0.95, 梱包: 0.90, 出荷: 0.85 },
    note: "全数合わせが速い。入荷に置くと差異を持ち込まない（疑義−60%）",
  },
  {
    id: "nagi", name: "凪", role: "ピッキング", home: "仕分け",
    mult: { 入荷: 0.90, 仕分け: 1.25, 梱包: 0.80, 出荷: 0.90 },
    note: "定番棚なら速い。仕分けに置くと取り違えが増える（疑義の見逃し+）",
  },
  {
    id: "toko", name: "透子", role: "在庫・補充", home: "仕分け",
    mult: { 入荷: 0.85, 仕分け: 1.00, 梱包: 0.95, 出荷: 0.90 },
    note: "仕分けに置くと面切れしない。離すと時間とともに仕分けが落ちる",
  },
  {
    id: "mashiro", name: "真白", role: "出荷検品・照合", home: "出荷",
    mult: { 入荷: 0.90, 仕分け: 0.85, 梱包: 1.00, 出荷: 1.10 },
    note: "出荷に置くと送り状照合で誤出荷を止める（検出+90%）",
  },
];

export const MODES = {
  pick: {
    single: { name: "シングル", rate: 0.85, suspectBonus: 0, note: "1注文ずつ。混ざらない" },
    batch: { name: "バッチ", rate: 1.15, suspectBonus: 0.03, note: "まとめ摘み。速いが取り違え" },
    wave: { name: "ウェーブ", rate: 0.95, suspectBonus: 0, waveRelease: true, note: "便単位で解放" },
  },
  inspect: {
    normal: { name: "通常検品", rateMul: 1.0, catch: 0.25, note: "速いが見逃す" },
    extra: { name: "追加検品", rateMul: 0.62, catch: 0.90, note: "遅いが止める" },
  },
};

// 設備（予算1。設計例）
export const EQUIPMENT = {
  none: { name: "なし", note: "人手のみ" },
  dps: { name: "DPS（棚ランプ）", note: "摘み違いが減る（仕分け+22%）" },
  das: { name: "DAS（仕分けランプ）", note: "振り分けが速い（仕分け+35%）" },
  weight: { name: "重量検品", note: "疑義の検出力+35%" },
};

export const CONFIG = {
  base: { 入荷: 2.4, 仕分け: 1.15, 梱包: 1.9, 出荷: 1.5 },
  bayCount: 2,
  score: { onTime: 10, unshipped: 3, misShip: 80 },
  // 面切れ（透子が仕分けにいないと棚が痩せる）
  facesDecay: 0.035,  // /秒
  facesRecover: 0.06, // /秒
  facesFloor: 0.55,
};

export const SHIFTS = [
  {
    id: 1, name: "第1シフト 朝（港の市の前日）", seed: 5101,
    trucks: [{ at: 55, name: "便A" }, { at: 100, name: "便B" }, { at: 145, name: "便C" }],
    waves: [
      { start: 6, end: 26, n: 70, size: "中", suspect: 4 },
      { start: 60, end: 80, n: 60, size: "少", suspect: 3 },
      { start: 104, end: 126, n: 70, size: "中", suspect: 4 },
    ],
    fault: { stage: "梱包", tMin: 70, tMax: 95 },
  },
  {
    id: 2, name: "第2シフト 昼（新規の荷主）", seed: 5202,
    trucks: [{ at: 50, name: "便A" }, { at: 92, name: "便B" }, { at: 138, name: "便C" }],
    waves: [
      { start: 4, end: 24, n: 80, size: "多", suspect: 5 },
      { start: 58, end: 78, n: 60, size: "中", suspect: 3 },
      { start: 102, end: 124, n: 50, size: "少", suspect: 3 },
    ],
    fault: { stage: "仕分け", tMin: 65, tMax: 90 },
  },
  {
    id: 3, name: "第3シフト 夕（空かないバース）", seed: 5303,
    trucks: [{ at: 55, name: "便A" }, { at: 95, name: "便B" }, { at: 140, name: "便C" }],
    waves: [
      { start: 8, end: 28, n: 65, size: "中", suspect: 4 },
      { start: 52, end: 72, n: 75, size: "多", suspect: 4 },
      { start: 100, end: 122, n: 70, size: "多", suspect: 3 },
    ],
    fault: { stage: "出荷", tMin: 60, tMax: 85 },
  },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSchedule(shift) {
  const rnd = mulberry32(shift.seed);
  const waves = shift.waves.map((w) => {
    const start = w.start + rnd() * 6;
    const gap = (w.end - w.start) / w.n;
    const suspectAt = new Set();
    while (suspectAt.size < w.suspect) suspectAt.add(Math.floor(rnd() * w.n));
    return { ...w, start, gap, suspectAt };
  });
  const at = shift.fault.tMin + rnd() * (shift.fault.tMax - shift.fault.tMin);
  return { waves, fault: { stage: shift.fault.stage, at, taper: 3, dur: 8 } };
}

export function defaultPlan() {
  return { pick: "single", inspect: "normal", equipment: "none", assign: { azusa: "入荷", nagi: "仕分け", toko: "梱包", mashiro: "出荷" } };
}

export function createRun(shiftIndex, plan) {
  const shift = SHIFTS[shiftIndex];
  return {
    shiftIndex, shift, plan: JSON.parse(JSON.stringify(plan)),
    t: 0, seq: 0, orders: [],
    queues: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    carry: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    faces: 1, facesDownSec: 0,
    traveling: {}, // staffId -> 残り秒
    pending: {},   // staffId -> 移動先
    waveIdx: 0, pendingCount: 0, gapLeft: 0, inWave: false,
    truckIdx: 0, trucks: shift.trucks.map((t) => ({ ...t })),
    counts: { onTime: 0, unshipped: 0, misShip: 0, caught: 0 },
    touch: {},     // staffId -> 移動回数
    peak: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    hours: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    log: [],
    sched: buildSchedule(shift),
  };
}

export function staffAt(run, stage) {
  return STAFF.filter((s) => run.plan.assign[s.id] === stage);
}

export function rates(run) {
  const cap = { ...CONFIG.base };
  for (const stage of STAGES) {
    const people = staffAt(run, stage);
    if (!people.length) { cap[stage] *= 0.45; continue; } // 無人
    let m = 1;
    people.forEach((p) => { m *= p.mult[stage]; });
    cap[stage] *= m * (people.length > 1 ? 1.35 : 1);
  }
  const pick = MODES.pick[run.plan.pick];
  cap["仕分け"] *= pick.rate;
  if (run.plan.equipment === "dps") cap["仕分け"] *= 1.22;
  if (run.plan.equipment === "das") cap["仕分け"] *= 1.35;
  if (pick.waveRelease) {
    const tr = run.trucks[run.truckIdx];
    if (!(tr && tr.at - run.t <= 30)) cap["入荷"] = 0;
  }
  // 面切れ: 透子が仕分けにいなければ棚が痩せる
  if (run.plan.assign.toko !== "仕分け") cap["仕分け"] *= Math.max(CONFIG.facesFloor, run.faces);
  // 検品
  cap["梱包"] *= MODES.inspect[run.plan.inspect].rateMul;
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

// 人を工程へ移す（移動1.6秒・その間は働かない）
export function moveStaff(run, staffId, stage) {
  if (run.plan.assign[staffId] === stage) return false;
  run.plan.assign[staffId] = stage;
  run.traveling[staffId] = TRAVEL;
  run.touch[staffId] = (run.touch[staffId] || 0) + 1;
  run.log.push({ t: Math.round(run.t), staffId, to: stage });
  return true;
}

function catchSuspect(run, order) {
  // 検品（梱包）で見つけるか、真白が出荷にいれば照合で止める
  const inspect = MODES.inspect[run.plan.inspect];
  const pick = MODES.pick[run.plan.pick];
  const mispickBias = run.plan.assign.nagi === "仕分け" ? 0.04 : 0;
  const eqBonus = run.plan.equipment === "weight" ? 0.35 : 0;
  const eff = Math.min(0.99, inspect.catch + mispickBias + pick.suspectBonus + eqBonus);
  const roll = mulberry32((order.id * 7919 + 13) ^ 0x5f3a)();
  if (roll < eff) return "inspect";
  if (run.plan.assign.mashiro === "出荷") {
    const roll2 = mulberry32((order.id * 104729 + 7) ^ 0x9e37)();
    if (roll2 < 0.90) return "scan";
  }
  return null;
}

export function tick(run) {
  if (run.t >= RUN_SECONDS) return;
  run.t = Math.round((run.t + DT) * 10) / 10;
  const dt = DT;

  // 移動
  for (const id of Object.keys(run.traveling)) {
    run.traveling[id] = Math.max(0, run.traveling[id] - dt);
  }

  // 面切れ
  if (run.plan.assign.toko === "仕分け") {
    run.faces = Math.min(1, run.faces + CONFIG.facesRecover * dt);
  } else {
    run.faces = Math.max(CONFIG.facesFloor, run.faces - CONFIG.facesDecay * dt);
    run.facesDownSec += dt;
  }

  // 便の出発
  const truck = run.trucks[run.truckIdx];
  if (truck && run.t >= truck.at) {
    const loadable = run.orders.filter((o) => o.stage === "出荷" && o.due === truck.name);
    for (const o of loadable) {
      o.stage = "shipped";
      run.counts.onTime += 1;
      if (o.suspect && !o.cleared) run.counts.misShip += 1;
    }
    run.queues["出荷"] = Math.max(0, run.queues["出荷"] - loadable.length);
    run.truckIdx += 1;
    const next = run.trucks[run.truckIdx];
    const left = run.orders.filter((o) => o.stage !== "shipped" && o.due === truck.name);
    if (next) left.forEach((o) => { o.due = next.name; });
    else left.forEach((o) => { o.stage = "lost"; run.counts.unshipped += 1; });
  }

  // 入荷（注文づくり）
  const w = run.sched.waves[run.waveIdx];
  if (w) {
    if (!run.inWave && run.t >= w.start) { run.inWave = true; run.pendingCount = w.n; run.gapLeft = 0; }
    if (run.inWave && run.pendingCount > 0) {
      run.gapLeft -= dt;
      if (run.gapLeft <= 0) {
        const idx = w.n - run.pendingCount;
        run.pendingCount -= 1;
        // 梓が入荷にいれば「差異を持ち込まない」→疑義が減る
        let suspect = w.suspectAt.has(idx);
        if (suspect && run.plan.assign.azusa === "入荷") {
          suspect = mulberry32((run.seq + 1) * 31337 % 1000 + w.suspect)() < 0.4;
        }
        const dueIdx = Math.min(run.trucks.length - 1, Math.max(run.truckIdx, 0));
        run.orders.push({ id: ++run.seq, stage: "入荷", due: run.trucks[dueIdx].name, suspect, cleared: false });
        run.queues["入荷"] += 1;
        run.gapLeft = w.gap;
      }
    }
    if (run.inWave && run.pendingCount === 0) { run.waveIdx += 1; run.inWave = false; }
  }

  const cap = rates(run);
  for (const stage of STAGES) {
    run.peak[stage] = Math.max(run.peak[stage], run.queues[stage]);
    run.hours[stage] += dt / 3600 * 0; // 実時間ではなくシフト内秒で数える（下で別途）
    if (stage === "出荷") continue; // 積込は便で行う
    run.carry[stage] += cap[stage] * dt;
    let move = Math.floor(run.carry[stage]);
    if (move <= 0) continue;
    move = Math.min(move, run.queues[stage]);
    if (move <= 0) continue;
    run.carry[stage] -= move;
    run.queues[stage] -= move;
    const slice = run.orders.filter((o) => o.stage === stage).slice(0, move);
    for (const o of slice) {
      if (stage === "梱包") {
        const found = o.suspect && !o.cleared ? catchSuspect(run, o) : null; // 一度止めた荷は通す
        if (found) {
          o.cleared = true;
          run.counts.caught += 1;
          o.stage = "仕分け";           // 手戻り
          run.queues["仕分け"] += 1;
          continue;
        }
        o.stage = "出荷";
        run.queues["出荷"] += 1;
      } else {
        const nxt = STAGES[STAGES.indexOf(stage) + 1];
        o.stage = nxt;
        run.queues[nxt] += 1;
      }
    }
  }
}

export function finish(run) {
  const shipped = run.orders.filter((o) => o.stage === "shipped").length;
  const unshipped = run.orders.length - shipped;
  const score = run.counts.onTime * CONFIG.score.onTime
    - run.counts.misShip * CONFIG.score.misShip
    - unshipped * CONFIG.score.unshipped;
  // 工程別の処理数と人時（1人×稼働秒）
  const capacity = {};
  for (const stage of STAGES) {
    const people = staffAt(run, stage).length;
    capacity[stage] = { people, perHour: people ? Math.round((shipped * 0.61) / Math.max(0.01, people * RUN_SECONDS / 3600)) : 0 };
  }
  return {
    shift: run.shift.name, shipped, onTime: run.counts.onTime, misShip: run.counts.misShip,
    caught: run.counts.caught, unshipped, total: run.orders.length, score,
    facesDownSec: Math.round(run.facesDownSec), peak: { ...run.peak }, capacity,
  };
}

export function diagnose(run, res) {
  const order = STAGES.map((s) => [s, run.peak[s]]).sort((a, b) => b[1] - a[1]);
  const worst = order[0][0];
  const moves = Object.entries(run.touch).map(([id, n]) => `${STAFF.find((s) => s.id === id).name}${n}回`).join("・");
  const lines = [];
  lines.push(`最初に詰まったのは${worst}（最大${order[0][1]}件）`);
  if (res.misShip) lines.push(`誤出荷${res.misShip}件（止めた${res.caught}件）`);
  if (res.unshipped) lines.push(`未出荷${res.unshipped}件`);
  if (res.facesDownSec > 20) lines.push(`面切れ${res.facesDownSec}秒（透子を仕分けから離した時間）`);
  lines.push(`配置の変更: ${moves || "なし"}`);
  return lines.join("。") + "。";
}

// 検証用: 最後まで走らせる
export function runToEnd(shiftIndex, plan, onTick) {
  const run = createRun(shiftIndex, plan);
  while (run.t < RUN_SECONDS) {
    if (onTick) onTick(run);
    tick(run);
  }
  return { run, result: finish(run) };
}
