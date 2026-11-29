
import { SHIFTS, createRun, tick, finish, defaultPlan, rates } from "./core_v5.js";
const run = createRun(0, defaultPlan());
const marks = {};
while (run.t < 150) {
  tick(run);
  if (run.t % 30 < 0.1) {
    const by = {};
    run.orders.forEach(o => by[o.stage] = (by[o.stage]||0)+1);
    console.log(run.t.toFixed(0), JSON.stringify(by), "q=", JSON.stringify(run.queues), "cap=", JSON.stringify(Object.fromEntries(Object.entries(rates(run)).map(([k,v])=>[k,+v.toFixed(2)]))));
  }
}
const r = finish(run);
console.log("RESULT", JSON.stringify({shipped:r.shipped,onTime:r.onTime,mis:r.misShip,un:r.unshipped,total:r.total}));
