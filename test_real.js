import { SHIFTS, CONFIG, createRun, tick, finish, sendFloat, rates, diagnoseRun, RUN_SECONDS, faultState } from "./core_real.js";

function play(shiftIdx, { equipment, policy }) {
  const run = createRun(shiftIdx, { equipment });
  let lastDecision = -99;
  while (run.t < RUN_SECONDS) {
    // プレイヤーの判断（ポリシー）: 0.5秒ごとに考える
    if (run.t - lastDecision >= 0.5) {
      const cap = rates(run);
      const stage = policy(run, cap);
      if (stage) sendFloat(run, stage);
      lastDecision = run.t;
    }
    tick(run);
  }
  return { run, result: finish(run) };
}

const P0 = () => null; // 何もしない（応援は出荷のまま）

const P1 = (run) => { // 反応型: 一番たまっている工程に、たまってから送る
  const q = run.queues;
  const worst = Object.entries(q).sort((a, b) => b[1] - a[1])[0];
  if (worst && worst[1] >= 14 && run.floatAt !== worst[0] && run.floatTravel <= 0) return worst[0];
  return null;
};

const P2 = (run) => { // 先回り型: 予報の波の手前で準備し、故障の予兆で動く
  const f = faultState(run);
  if (f && f.phase === "予兆" && run.floatTravel <= 0) return f.stage;
  const nextWave = run.schedule.waves.find((w) => w.start > run.t && w.start - run.t < 6);
  if (nextWave && run.floatTravel <= 0) {
    const target = nextWave.n >= 40 ? "仕分け" : "梱包";
    if (run.floatAt !== target) return target;
  }
  // 波の間は、溜まっている工程へ（ただし閾値は低め）
  const worst = Object.entries(run.queues).sort((a, b) => b[1] - a[1])[0];
  if (worst && worst[1] >= 8 && run.floatAt !== worst[0] && run.floatTravel <= 0) return worst[0];
  return null;
};

const planFar = { e1: "far", e2: "far" };
const planNear = { e1: "near", e2: "near" };

console.log("=== v0.2 リアルタイムコア: 方針別の結果（3シフト・シード固定） ===");
for (let i = 0; i < SHIFTS.length; i++) {
  const rows = [
    ["P0 何もしない（設備は遠い）", play(i, { equipment: planFar, policy: P0 })],
    ["P1 反応型（溜まってから送る・設備は遠い）", play(i, { equipment: planFar, policy: P1 })],
    ["P2 先回り型（設備は近い＋予報/予兆で動く）", play(i, { equipment: planNear, policy: P2 })],
  ];
  console.log(`\n[${SHIFTS[i].name}] 予報: ${SHIFTS[i].waves.map((w) => w.size + `(${w.tMin}〜${w.tMax}s)`).join(" / ")}`);
  rows.forEach(([label, { run, result }]) => {
    console.log(`  ${label}: 期限内${result.onTime} 遅れ回収${result.late} 未出荷${result.unshipped} スコア${result.score} 送信${result.log.length}回`);
    console.log(`    診断: ${diagnoseRun(result, run)}`);
  });
}
