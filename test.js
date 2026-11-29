import { CONFIG, STAGES, simulateShift, diagnose, planNaive, planEquipmentOnly, planStaffOnly, planInformed } from "./core.js";

const line = (label, r) => `${label}: 期限内${r.shippedOnTime}/${r.total} 積み残し${r.leftover} 連鎖${r.chainTotal}`;

console.log("=== 合格条件の検証（計算コア / 3シフト） ===");
const plans = {
  "A 素人（設備は遠い・全員持ち場固定）": planNaive(),
  "B 設備だけ近接（人員は固定）": planEquipmentOnly(),
  "C 人員だけ再配置（設備は遠い）": planStaffOnly(),
  "D 設備近接＋人員を毎ターン再配置": planInformed(),
};
let diffOK = 0, chainOK = 0;
for (let i = 0; i < CONFIG.shifts.length; i++) {
  console.log(`\n[${CONFIG.shifts[i].name}] 入荷${CONFIG.shifts[i].waves.reduce((a, b) => a + b, 0)}個`);
  for (const [name, plan] of Object.entries(plans)) {
    const r = simulateShift(i, plan);
    console.log("  " + line(name, r));
    if (i === 0) console.log("    診断: " + diagnose(r));
  }
  const a = simulateShift(i, plans["A 素人（設備は遠い・全員持ち場固定）"]);
  const d = simulateShift(i, plans["D 設備近接＋人員を毎ターン再配置"]);
  const b = simulateShift(i, plans["B 設備だけ近接（人員は固定）"]);
  const c = simulateShift(i, plans["C 人員だけ再配置（設備は遠い）"]);
  console.log(`  → 判断の効果: D−A = 期限内+${d.shippedOnTime - a.shippedOnTime}個 / 積み残し−${a.leftover - d.leftover}個`);
  console.log(`     内訳: 設備だけで+${b.shippedOnTime - a.shippedOnTime}個、人員だけで+${c.shippedOnTime - a.shippedOnTime}個`);
  if (d.shippedOnTime - a.shippedOnTime >= 4) diffOK++;
  if (d.chainTotal > 0) chainOK++;
}

const again1 = JSON.stringify(simulateShift(1, plans["D 設備近接＋人員を毎ターン再配置"]));
const again2 = JSON.stringify(simulateShift(1, plans["D 設備近接＋人員を毎ターン再配置"]));

const tapsPerTurn = CONFIG.staff.length + 1;
const tapsPerShift = tapsPerTurn * CONFIG.turns + CONFIG.equipment.length;

console.log("\n=== 判定 ===");
console.log("① 詰まりが判断で動く:", diffOK === 3 ? "PASS" : "FAIL", `(3シフト中${diffOK}で期限内+4個以上)`);
console.log("② 雪崩（同ターンに3工程以上動く荷）:", chainOK === 3 ? "PASS" : "FAIL", `(検出${chainOK}/3)`);
console.log("③ 3分で1シフトが閉じる:", CONFIG.turns === 4 ? "PASS" : "FAIL", `(4ターン・1ターン${tapsPerTurn}タップ・1シフト${tapsPerShift}タップ＋精算)`);
console.log("④ 決定論:", again1 === again2 ? "PASS" : "FAIL");

console.log("\n=== 第3シフト（D）ターン内訳 ===");
const r3 = simulateShift(2, plans["D 設備近接＋人員を毎ターン再配置"]);
for (const t of r3.turnLog) {
  console.log(`T${t.turn} 入荷${t.wave} 上限[${STAGES.map((s) => t.cap[s]).join("/")}] 流れた[${STAGES.map((s) => t.moved[s]).join("/")}] 残[${t.remain.join("/")}] 連鎖${t.chain}`);
}
console.log("ヒートマップ:");
r3.heatmap.forEach((row, i) => console.log(` T${i + 1}: ` + STAGES.map((s, j) => `${s}=${row[j]}`).join("  ")));
console.log("診断: " + diagnose(r3));
