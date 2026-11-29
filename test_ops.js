import { SHIFTS, CONFIG, runToEnd, planOf, STAGES, rates, sendFloat } from "./core_ops.js";

// 先回り: 律速（処理能力が最小の工程）に応援を置く
const policy = (run) => {
  if (run.floatTravel > 0) return;
  let best = null;
  for (const st of STAGES) {
    const trial = { ...run, floatAt: st, floatTravel: 0 };
    const cap = rates(trial);
    const minCap = Math.min(...STAGES.map((s) => cap[s]));
    const score = minCap * 1000 + run.queues[st];
    if (!best || score > best.score) best = { st, score };
  }
  if (best && best.st !== run.floatAt) sendFloat(run, best.st);
};

const plans = {
  "シングル＋通常検品＋設備なし": planOf("single", "normal", "none"),
  "シングル＋追加検品＋重量検品": planOf("single", "extra", "weight"),
  "バッチ＋通常検品＋DPS": planOf("batch", "normal", "dps"),
  "ウェーブ＋追加検品＋DAS": planOf("wave", "extra", "das"),
  "バッチ＋追加検品＋重量検品": planOf("batch", "extra", "weight"),
};

console.log("=== v0.4 方式・検品・設備の組み合わせ（3シフト・シード固定） ===");
for (const [name, plan] of Object.entries(plans)) {
  console.log(`\n[${name}]`);
  SHIFTS.forEach((sh, i) => {
    const { result } = runToEnd(i, plan, policy);
    console.log(`  ${sh.name}: 期限内${result.onTime}/${result.total} 誤出荷${result.misShip} 検品で停止${result.caught} 未出荷${result.unshipped} 点${result.score}`);
  });
}
