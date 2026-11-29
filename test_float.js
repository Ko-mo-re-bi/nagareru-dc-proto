// 応援の効き目（設備条件を固定して、応援の使い方だけ変える）
import { SHIFTS, createRun, tick, finish, sendFloat, RUN_SECONDS, STAGES, rates, faultState } from "./core_real.js";

function play(shiftIdx, { equipment, policy }) {
  const run = createRun(shiftIdx, { equipment });
  let last = -99;
  while (run.t < RUN_SECONDS) {
    if (run.t - last >= 0.5) { const st = policy(run); if (st) sendFloat(run, st); last = run.t; }
    tick(run);
  }
  return finish(run);
}

const HOME = () => null;                                  // 出荷に固定
const ALWAYS_PACK = () => "梱包";                          // 梱包に固定
const ADAPTIVE = (run) => {                                // 律速（最小処理能力）が上がる場所へ
  if (run.floatTravel > 0) return null;
  let best = null;
  for (const st of STAGES) {
    const trial = { ...run, floatAt: st, floatTravel: 0 };
    const cap = rates(trial);
    const minCap = Math.min(...STAGES.map((s) => cap[s]));
    const score = minCap * 1000 + run.queues[st];
    if (!best || score > best.score) best = { st, score };
  }
  return best && best.st !== run.floatAt ? best.st : null;
};

const plans = { "設備=遠い": { e1: "far", e2: "far" }, "設備=近い": { e1: "near", e2: "near" } };
console.log("=== 応援の効き目（設備条件を固定して比較） ===");
for (const [eqName, equipment] of Object.entries(plans)) {
  console.log(`\n[${eqName}]`);
  SHIFTS.forEach((sh, i) => {
    const home = play(i, { equipment, policy: HOME });
    const pack = play(i, { equipment, policy: ALWAYS_PACK });
    const ad = play(i, { equipment, policy: ADAPTIVE });
    console.log(`  ${sh.name}: 出荷固定 期限内${home.onTime}/未出荷${home.unshipped}/点${home.score} ｜ 梱包固定 ${pack.onTime}/${pack.unshipped}/${pack.score} ｜ 律速を見て動かす ${ad.onTime}/${ad.unshipped}/${ad.score}`);
  });
}
