// 定数スイープ v2: 応援(フロート)の効果を強め、判断の効き目を測る
import { CONFIG, STAGES } from "./core.js";

const FLEET = { s1: "入荷", s2: "仕分け", s3: "梱包", s4: "出荷" };
const FLOAT_ID = "s4";

function capsOf(base, eq, assign) {
  const cap = { ...base };
  for (const e of CONFIG.equipment) cap[e.stage] += eq[e.id] === "near" ? e.near : e.far;
  for (const s of CONFIG.staff) {
    const st = assign[s.id];
    cap[st] += st === FLEET[s.id] ? 3 : (s.id === FLOAT_ID ? 4 : 1);
  }
  return cap;
}

function sim(shiftIdx, base, eq, chooseFloat) {
  const q = { 入荷: [], 仕分け: [], 梱包: [], 出荷: [] };
  const done = [];
  const shift = CONFIG.shifts[shiftIdx];
  let chainTotal = 0;
  for (let t = 1; t <= 4; t++) {
    const wave = shift.waves[t - 1];
    const baseAssign = { s1: "入荷", s2: "仕分け", s3: "梱包", s4: "出荷" };
    const cap0 = capsOf(base, eq, baseAssign);
    const assign = { ...baseAssign, s4: chooseFloat(t, q, wave, cap0) };
    const cap = capsOf(base, eq, assign);
    q["入荷"].push(...Array.from({ length: wave }, () => ({ arrived: t, path: 0 })));
    for (let i = 0; i < STAGES.length; i++) {
      const st = STAGES[i];
      const n = Math.min(cap[st], q[st].length);
      for (let k = 0; k < n; k++) {
        const p = q[st].shift(); p.path++;
        if (i < STAGES.length - 1) { q[STAGES[i + 1]].push(p); if (p.path >= 3) chainTotal++; }
        else { p.shippedAt = t; done.push(p); }
      }
    }
  }
  const onTime = done.filter((p) => p.shippedAt - p.arrived <= 2).length;
  return { onTime, left: STAGES.reduce((a, s) => a + q[s].length, 0), chainTotal };
}

const bases = [
  { 入荷: 14, 仕分け: 6, 梱包: 6, 出荷: 10 },
  { 入荷: 14, 仕分け: 6, 梱包: 7, 出荷: 10 },
  { 入荷: 15, 仕分け: 6, 梱包: 6, 出荷: 10 },
];
for (const base of bases) {
  console.log("\nbase=" + JSON.stringify(base));
  for (let i = 0; i < 3; i++) {
    const naive = sim(i, base, { e1: "far", e2: "far" }, () => "出荷");
    const eqOnly = sim(i, base, { e1: "near", e2: "near" }, () => "出荷");
    const smart = sim(i, base, { e1: "near", e2: "near" }, (t, q, wave, cap0) => {
      const load = { 入荷: q["入荷"].length + wave, 仕分け: q["仕分け"].length, 梱包: q["梱包"].length, 出荷: q["出荷"].length };
      const deficit = (s) => (load[s] + 2) / cap0[s];
      return STAGES.slice().sort((a, b) => deficit(b) - deficit(a))[0];
    });
    console.log(`  S${i + 1}: 素人${naive.onTime} 設備のみ${eqOnly.onTime} 判断あり${smart.onTime} / 積残 素人${naive.left} 判断${smart.left} / 連鎖${smart.chainTotal} / 差${smart.onTime - naive.onTime}`);
  }
}
