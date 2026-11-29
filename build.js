// index.html を生成する（core.js / app.js をインライン化して単体で開けるようにする）
import { readFileSync, writeFileSync } from "node:fs";

const dir = new URL(".", import.meta.url).pathname;
const core = readFileSync(dir + "core.js", "utf8").replace(/^export\s+/gm, "");
const app = readFileSync(dir + "app.js", "utf8");
const tpl = readFileSync(dir + "template.html", "utf8");

const out = tpl.replace("/*__CORE__*/", core).replace("/*__APP__*/", app);
writeFileSync(dir + "index.html", out);
console.log("index.html written:", out.length, "bytes");
