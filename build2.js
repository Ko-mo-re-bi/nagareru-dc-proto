import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL(".", import.meta.url).pathname;
const core = readFileSync(dir + "core_real.js", "utf8").replace(/^export\s+/gm, "");
const app = readFileSync(dir + "app_v2.js", "utf8");
const tpl = readFileSync(dir + "template_v2.html", "utf8");
const out = tpl.replace("/*__CORE__*/", core).replace("/*__APP__*/", app);
writeFileSync(dir + "index.html", out);
console.log("index.html written:", out.length, "bytes");
