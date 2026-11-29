import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL(".", import.meta.url).pathname;
const strip = (f) => readFileSync(dir + f, "utf8").replace(/^export\s+/gm, "");
let tpl = readFileSync(dir + "template_v4.html", "utf8");
tpl = tpl.replace("/*__CORE__*/", strip("core_ops.js"))
         .replace("/*__FLOOR__*/", strip("floor.js"))
         .replace("/*__APP__*/", readFileSync(dir + "app_v4.js", "utf8"));
writeFileSync(dir + "index.html", tpl);
console.log("index.html written:", tpl.length);
