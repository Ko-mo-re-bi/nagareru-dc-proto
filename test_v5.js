import { SHIFTS, runToEnd, defaultPlan, finish, diagnose } from "./core_v5.js";

const base = defaultPlan();
const P = (over = {}) => ({ ...base, ...over, assign: { ...base.assign, ...(over.assign || {}) } });

const cases = {
  "A 初期配置（梓=入荷・凪=仕分け・透子=梱包・真白=出荷）": P(),
  "B 透子を仕分けへ（凪=梱包）": P({ assign: { toko: "仕分け", nagi: "梱包" } }),
  "C 真白を梱包へ（照合なし・凪=出荷）": P({ assign: { mashiro: "梱包", nagi: "出荷" } }),
  "D 初期配置＋バッチ摘み＋追加検品": P({ pick: "batch", inspect: "extra" }),
  "E 梓を梱包へ（入荷が無人）": P({ assign: { azusa: "梱包", toko: "梱包" } }),
};

for (const [name, plan] of Object.entries(cases)) {
  console.log(`\n■ ${name}`);
  SHIFTS.forEach((sh, i) => {
    const { run, result } = runToEnd(i, plan);
    const pk = Object.entries(result.peak).sort((a, b) => b[1] - a[1]).slice(0, 2)
      .map(([k, v]) => `${k}${v}`).join("/");
    console.log(`  ${sh.name}: 期限内${result.onTime}/${result.total} 誤出荷${result.misShip} 停止${result.caught} 未出荷${result.unshipped} 面切れ${result.facesDownSec}s 山=${pk} 点${result.score}`);
    if (i === 0) console.log(`    診断: ${diagnose(run, result)}`);
  });
}
