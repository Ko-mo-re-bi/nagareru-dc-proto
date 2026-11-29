// ながれる！配送センター — 計算コア（プロトタイプ / v3.1差分の4工程版）
// 工程: 入荷 → 仕分け → 梱包 → 出荷
// 1シフト = 準備 → 稼働4ターン → 精算（実時間 約3分）
// 判断: 設備の置き場所（準備で1回）／応援スタッフの行き先（毎ターン）

export const STAGES = ["入荷", "仕分け", "梱包", "出荷"];

export const CONFIG = {
  base: { 入荷: 14, 仕分け: 6, 梱包: 6, 出荷: 10 },
  staff: [
    { id: "s1", name: "佐野", home: "入荷", tag: "荷受けが早い" },
    { id: "s2", name: "三上", home: "仕分け", tag: "検品が得意" },
    { id: "s3", name: "小田", home: "梱包", tag: "梱包が早い" },
    { id: "s4", name: "林", home: "出荷", tag: "どこでも応援", float: true, bonus: 4 },
  ],
  homeBonus: 3,
  awayBonus: 1,
  equipment: [
    { id: "e1", name: "仕分け機", stage: "仕分け", near: 4, far: 0 },
    { id: "e2", name: "梱包台", stage: "梱包", near: 3, far: 0 },
  ],
  shifts: [
    { id: 1, name: "第1シフト 朝", waves: [12, 10, 12, 10] },
    { id: 2, name: "第2シフト 昼", waves: [14, 12, 14, 10] },
    { id: 3, name: "第3シフト 夕", waves: [16, 14, 18, 12] },
  ],
  deadlineTurns: 2,
  turns: 4,
};

export function capacities(plan, turn) {
  const cap = { ...CONFIG.base };
  for (const e of CONFIG.equipment) {
    const place = plan.equipment?.[e.id] ?? "far";
    cap[e.stage] += place === "near" ? e.near : e.far;
  }
  const assign = plan.assignments?.[turn - 1] || {};
  for (const s of CONFIG.staff) {
    const st = assign[s.id] ?? s.home;
    if (!st) continue;
    if (s.float) cap[st] += s.bonus;
    else cap[st] += st === s.home ? CONFIG.homeBonus : CONFIG.awayBonus;
  }
  return cap;
}

export function createShift(shiftIndex) {
  return {
    shiftIndex,
    shift: CONFIG.shifts[shiftIndex],
    queues: { 入荷: [], 仕分け: [], 梱包: [], 出荷: [] },
    done: [],
    turn: 0,
    heatmap: [],
    log: [],
    chainTotal: 0,
  };
}

// 1ターン進める。戻り値に演出用の情報（工程ごとの流れた数・連鎖数）を含む。
export function stepShift(state, plan) {
  const turn = state.turn + 1;
  const wave = state.shift.waves[turn - 1] ?? 0;
  const cap = capacities(plan, turn);
  const before = STAGES.map((s) => state.queues[s].length);
  state.queues["入荷"].push(...Array.from({ length: wave }, () => ({ arrived: turn, path: 0 })));
  const moved = {};
  let chain = 0;
  for (let i = 0; i < STAGES.length; i++) {
    const stage = STAGES[i];
    const limit = Math.min(cap[stage], state.queues[stage].length);
    moved[stage] = 0;
    for (let k = 0; k < limit; k++) {
      const p = state.queues[stage].shift();
      p.path = (p.path || 0) + 1;
      moved[stage]++;
      if (i < STAGES.length - 1) {
        state.queues[STAGES[i + 1]].push(p);
        if (p.path >= 3) chain++;
      } else {
        p.shippedAt = turn;
        state.done.push(p);
      }
    }
  }
  const remain = STAGES.map((s) => state.queues[s].length);
  state.turn = turn;
  state.heatmap.push(remain);
  state.chainTotal += chain;
  const entry = { turn, wave, cap, before, moved, remain, chain };
  state.log.push(entry);
  return entry;
}

export function finishShift(state) {
  const shippedOnTime = state.done.filter((p) => p.shippedAt - p.arrived <= CONFIG.deadlineTurns).length;
  const shippedLate = state.done.length - shippedOnTime;
  const leftover = STAGES.reduce((a, s) => a + state.queues[s].length, 0);
  const total = state.shift.waves.reduce((a, b) => a + b, 0);
  return {
    shift: state.shift.name,
    shippedOnTime,
    shippedLate,
    leftover,
    shipTotal: state.done.length,
    total,
    heatmap: state.heatmap,
    turnLog: state.log,
    chainTotal: state.chainTotal,
  };
}

export function simulateShift(shiftIndex, plan) {
  const st = createShift(shiftIndex);
  for (let t = 0; t < CONFIG.turns; t++) stepShift(st, plan);
  return finishShift(st);
}

// ---- 1行診断 ----
export function diagnose(result) {
  const sums = STAGES.map((s, i) => ({
    stage: s,
    sum: result.heatmap.reduce((acc, row) => acc + row[i], 0),
    peak: Math.max(0, ...result.heatmap.map((r) => r[i])),
  }));
  const worst = sums.slice().sort((a, b) => b.sum - a.sum)[0];
  if (!worst || worst.sum === 0) return "詰まりなし。締切どおりに流れています。";
  return `${worst.stage}が最大の詰まり（合計${worst.sum}個・最大${worst.peak}個）。ここに応援か設備を寄せると流れが戻ります。`;
}

// ---- 検証用の戦略 ----
const homeAssign = () => {
  const a = {};
  CONFIG.staff.forEach((s) => (a[s.id] = s.home));
  return a;
};

// 応援（float）の行き先を「工程の最小能力が最大になる」ように選ぶ＝ライン全体の律速を上げる判断
function chooseFloat(plan, turn, queues, wave) {
  const base = { ...plan.assignments[turn - 1] };
  let best = null;
  for (const st of STAGES) {
    const cap = capacities({ ...plan, assignments: [...plan.assignments.slice(0, turn - 1), { ...base, s4: st }] }, turn);
    const minCap = Math.min(...STAGES.map((s) => cap[s]));
    const load = (queues[st]?.length || 0) + (st === "入荷" ? wave : 0);
    const score = minCap * 1000 + load;
    if (!best || score > best.score) best = { st, score };
  }
  return best.st;
}

function playStrategy({ equipment, adaptive }) {
  const plan = { equipment, assignments: [] };
  const st = createShift(0);
  for (let t = 0; t < CONFIG.turns; t++) {
    const turn = t + 1;
    const wave = CONFIG.shifts[0].waves[t] ?? 0;
    const a = homeAssign();
    plan.assignments.push(a);
    if (adaptive) {
      a.s4 = chooseFloat(plan, turn, st.queues, wave);
    }
    stepShift(st, plan);
  }
  return plan;
}

export const planNaive = () => playStrategy({ equipment: { e1: "far", e2: "far" }, adaptive: false });
export const planEquipmentOnly = () => playStrategy({ equipment: { e1: "near", e2: "near" }, adaptive: false });
export const planStaffOnly = () => playStrategy({ equipment: { e1: "far", e2: "far" }, adaptive: true });
export const planInformed = () => playStrategy({ equipment: { e1: "near", e2: "near" }, adaptive: true });
