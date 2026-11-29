// ながれる！配送センター v0.2 — リアルタイム・コア（案A）
// 稼働は止まらない。プレイヤーの動詞は「工程をタップして応援（林）を送る」だけ。
// 決定論: シード固定。乱数は「外から来る条件」だけに使い、介入のたびに引き直さない。

export const STAGES = ["入荷", "仕分け", "梱包", "出荷"];
export const DT = 0.1; // 秒/ティック
export const RUN_SECONDS = 150; // 設計例: 稼働150秒（準備・精算を足して約3分）

export const CONFIG = {
  baseRate: { 入荷: 2.0, 仕分け: 0.85, 梱包: 0.7, 出荷: 1.5 }, // 個/秒
  staffHomeBonus: 0.35, // 得意工程で働く固定スタッフ
  staffAwayBonus: 0.2,
  floatRate: 0.5, // 応援（林）: どこでも同じ
  travelSeconds: 2.0, // 応援の移動時間（移動中は働けない）
  equipment: [
    { id: "e1", name: "仕分け機", stage: "仕分け", near: 0.5, far: 0 },
    { id: "e2", name: "梱包台", stage: "梱包", near: 0.4, far: 0 },
  ],
  staff: [
    { id: "s1", name: "佐野", home: "入荷", tag: "荷受けが早い" },
    { id: "s2", name: "三上", home: "仕分け", tag: "検品が得意" },
    { id: "s3", name: "小田", home: "梱包", tag: "梱包が早い" },
    { id: "s4", name: "林", home: "出荷", tag: "どこでも応援", float: true },
  ],
  score: { onTime: 10, recovered: 3 }, // 期限内と、遅れてでも回収した荷物
};

// シフト定義: 到着の波（開始時刻の幅・量の目安・実値はシードで決まる）
// 予報は「時刻は幅、量は少・中・多」。実値は band の中でシードが決める。
export const SHIFTS = [
  {
    id: 1, name: "第1シフト 朝", seed: 1101,
    waves: [
      { tMin: 8, tMax: 18, size: "中", n: 88, gap: 0.18 },
      { tMin: 55, tMax: 70, size: "少", n: 58, gap: 0.24 },
      { tMin: 100, tMax: 115, size: "中", n: 78, gap: 0.18 },
    ],
    fault: { stage: "梱包", tMin: 60, tMax: 90 },
  },
  {
    id: 2, name: "第2シフト 昼", seed: 2202,
    waves: [
      { tMin: 5, tMax: 12, size: "多", n: 82, gap: 0.15 },
      { tMin: 60, tMax: 75, size: "中", n: 60, gap: 0.22 },
      { tMin: 105, tMax: 120, size: "少", n: 40, gap: 0.3 },
    ],
    fault: { stage: "仕分け", tMin: 70, tMax: 100 },
  },
  {
    id: 3, name: "第3シフト 夕", seed: 3303,
    waves: [
      { tMin: 10, tMax: 20, size: "中", n: 60, gap: 0.22 },
      { tMin: 50, tMax: 62, size: "多", n: 80, gap: 0.16 },
      { tMin: 95, tMax: 110, size: "多", n: 74, gap: 0.16 },
    ],
    fault: { stage: "出荷", tMin: 55, tMax: 80 },
  },
];

// --- 決定的な擬似乱数 ---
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
    const start = w.tMin + rnd() * (w.tMax - w.tMin);
    const gap = w.gap * (0.85 + rnd() * 0.3);
    return { start, gap, n: w.n, size: w.size, tMin: w.tMin, tMax: w.tMax };
  });
  const faultAt = shift.fault.tMin + rnd() * (shift.fault.tMax - shift.fault.tMin);
  return { waves, fault: { stage: shift.fault.stage, at: faultAt, taper: 3, dur: 8 } };
}

// 状態
export function createRun(shiftIndex, plan) {
  const shift = SHIFTS[shiftIndex];
  const schedule = buildSchedule(shift);
  return {
    shiftIndex, shift, schedule, plan,
    t: 0,
    queues: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    carry: { 入荷: 0, 仕分け: 0, 梱包: 0, 出荷: 0 },
    floatAt: "出荷",   // 現在地
    floatTravel: 0,    // 残り移動秒（>0 の間は働けない）
    pendingWave: 0,    // 未投入の荷物
    pendingGap: 0,
    waveIdx: 0,
    parcels: [],       // {due, shippedAt|null}
    onTime: 0, late: 0, unshipped: 0,
    log: [],
  };
}

export function forecastText(shift) {
  return shift.waves
    .map((w) => `${w.size}（${w.tMin}〜${w.tMax}秒）`)
    .join(" / ");
}

export function rates(run) {
  const cap = { ...CONFIG.baseRate };
  for (const e of CONFIG.equipment) {
    if ((run.plan.equipment[e.id] || "far") === "near") cap[e.stage] += e.near;
  }
  for (const s of CONFIG.staff) {
    if (s.float) {
      if (run.floatTravel <= 0) cap[run.floatAt] += CONFIG.floatRate;
    } else {
      cap[s.home] += CONFIG.staffHomeBonus;
    }
  }
  // 故障（予兆3秒つき）
  const f = run.schedule.fault;
  const dt = run.t - f.at;
  if (dt >= -f.taper && dt < 0) cap[f.stage] *= 0.85;
  else if (dt >= 0 && dt < f.dur) cap[f.stage] *= 0.5;
  return cap;
}

export function faultState(run) {
  const f = run.schedule.fault;
  const dt = run.t - f.at;
  if (dt >= -f.taper && dt < 0) return { stage: f.stage, phase: "予兆", left: -dt };
  if (dt >= 0 && dt < f.dur) return { stage: f.stage, phase: "故障中", left: f.dur - dt };
  if (dt >= f.dur && dt < f.dur + 4) return { stage: f.stage, phase: "復旧", left: f.dur + 4 - dt };
  return null;
}

// プレイヤーの唯一の操作: 応援を送る
export function sendFloat(run, stage) {
  if (stage === run.floatAt && run.floatTravel <= 0) return false;
  run.floatAt = stage;
  run.floatTravel = CONFIG.travelSeconds;
  run.log.push({ t: run.t, action: "send", stage });
  return true;
}

export function tick(run) {
  if (run.t >= RUN_SECONDS) return;
  run.t = Math.round((run.t + DT) * 10) / 10;
  const dt = DT;

  if (run.floatTravel > 0) run.floatTravel = Math.max(0, run.floatTravel - dt);

  // 到着（波）
  const w = run.schedule.waves[run.waveIdx];
  if (w) {
    if (run.pendingWave === 0 && run.t >= w.start && run.queues["入荷"] === 0 && !run._started) {
      run.pendingWave = w.n; run._started = true;
    }
    if (run._started && run.pendingWave > 0) {
      run.pendingGap -= dt;
      if (run.pendingGap <= 0) {
        run.pendingWave -= 1;
        const due = run.t + 23; // 設計例: 到着から23秒以内に出荷で「期限内」
        run.parcels.push({ due, shippedAt: null });
        run.queues["入荷"] += 1;
        run.pendingGap = w.gap;
      }
    }
    if (run._started && run.pendingWave === 0) {
      run.waveIdx += 1; run._started = false; run.pendingGap = 0;
    }
  }

  const cap = rates(run);
  for (let i = 0; i < STAGES.length; i++) {
    const st = STAGES[i];
    run.carry[st] += cap[st] * dt;
    let move = Math.floor(run.carry[st]);
    if (move <= 0) continue;
    move = Math.min(move, run.queues[st]);
    run.carry[st] -= move;
    run.queues[st] -= move;
    if (i < STAGES.length - 1) {
      run.queues[STAGES[i + 1]] += move;
    } else {
      // 出荷: 先頭から期限判定
      let n = move;
      const shipped = [];
      while (n > 0 && run.parcels.length) {
        const p = run.parcels.find((x) => x.shippedAt === null);
        if (!p) break;
        p.shippedAt = run.t;
        if (p.shippedAt <= p.due) run.onTime += 1; else run.late += 1;
        shipped.push(p);
        n -= 1;
      }
    }
  }
}

export function finish(run) {
  const pending = run.parcels.filter((p) => p.shippedAt === null).length;
  run.unshipped = pending + run.queues["入荷"] + run.queues["仕分け"] + run.queues["梱包"] + run.queues["出荷"];
  const score = run.onTime * CONFIG.score.onTime + run.late * CONFIG.score.recovered;
  return {
    shift: run.shift.name, onTime: run.onTime, late: run.late, unshipped: run.unshipped,
    total: run.parcels.length, score, log: run.log,
    recoveryRate: run.late + run.onTime ? Math.round((run.late / (run.late + run.onTime)) * 100) : 0,
  };
}

export function runToEnd(shiftIndex, plan, onTick) {
  const run = createRun(shiftIndex, plan);
  while (run.t < RUN_SECONDS) {
    tick(run);
    if (onTick) onTick(run);
  }
  return { run, result: finish(run) };
}

export function diagnoseRun(result, run) {
  const l = result.log || [];
  const sends = l.length;
  const stages = {};
  l.forEach((x) => (stages[x.stage] = (stages[x.stage] || 0) + 1));
  const top = Object.entries(stages).sort((a, b) => b[1] - a[1])[0];
  const fault = run ? run.schedule.fault : null;
  const sendsBeforeFault = fault ? l.filter((x) => x.t < fault.at).length : 0;
  const parts = [];
  parts.push(`応援を${sends}回送った${top ? `（最多は${top[0]}に${top[1]}回）` : ""}`);
  if (fault) {
    parts.push(sendsBeforeFault > 0
      ? `${fault.stage}の故障（${Math.round(fault.at)}秒）より前に${sendsBeforeFault}回動かしていた`
      : `${fault.stage}の故障（${Math.round(fault.at)}秒）に備える動きがなかった`);
  }
  if (result.late > 0) parts.push(`遅れて回収${result.late}個`);
  if (result.unshipped > 0) parts.push(`未出荷${result.unshipped}個`);
  return parts.join("。") + "。";
}
