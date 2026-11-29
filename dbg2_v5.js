
import { createRun, tick, rates, defaultPlan, STAGES } from "./core_v5.js";
const run = createRun(0, defaultPlan());
let moved = {入荷:0,仕分け:0,梱包:0,出荷:0};
while (run.t < 150) {
  const before = run.orders.length;
  tick(run);
  if (Math.abs(run.t - 80) < 0.05 || Math.abs(run.t - 120) < 0.05) {
    const by = {};
    run.orders.forEach(o => by[o.stage] = (by[o.stage]||0)+1);
    console.log("t", run.t, "by", JSON.stringify(by), "carry", JSON.stringify(Object.fromEntries(Object.entries(run.carry).map(([k,v])=>[k,+v.toFixed(2)]))), "queues", JSON.stringify(run.queues));
  }
}
console.log("total orders", run.orders.length, "carryEnd", JSON.stringify(run.carry));
