
import { createRun, tick, defaultPlan } from "./core_v5.js";
const run = createRun(0, defaultPlan());
while (run.t < 80) tick(run);
const stages = {};
run.orders.forEach(o => { stages[String(o.stage)] = (stages[String(o.stage)]||0)+1; });
console.log("count", run.orders.length, JSON.stringify(stages));
console.log("queues", JSON.stringify(run.queues));
console.log("sample", JSON.stringify(run.orders.slice(-3)));
console.log("counts", JSON.stringify(run.counts), "trucks", JSON.stringify(run.trucks), "idx", run.truckIdx);
