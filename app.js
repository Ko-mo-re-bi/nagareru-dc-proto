// ながれる！配送センター — UIモックのアプリ層
// core.js の関数（CONFIG, STAGES, createShift, stepShift, finishShift, capacities, diagnose）を前提にする

const $ = (id) => document.getElementById(id);
const state = {
  shiftIdx: 0,
  phase: "prep",
  plan: { equipment: { e1: "far", e2: "far" }, assignments: [] },
  sim: null,
  selected: null,
  lastResult: null,
};

function show(name) {
  state.phase = name;
  ["prep", "run", "settle"].forEach((k) => $("s-" + k).classList.toggle("on", k === name));
  $("topBadge").textContent = name === "prep" ? "準備" : name === "run" ? "稼働" : "精算";
}

function renderPrep() {
  const btns = $("shiftBtns");
  btns.innerHTML = "";
  CONFIG.shifts.forEach((s, i) => {
    const b = document.createElement("button");
    b.textContent = s.name;
    b.className = i === state.shiftIdx ? "sel" : "";
    b.onclick = () => { state.shiftIdx = i; renderPrep(); };
    btns.appendChild(b);
  });

  const fc = $("forecast");
  fc.innerHTML = CONFIG.shifts
    .map((s, i) => {
      const total = s.waves.reduce((a, b) => a + b, 0);
      return `<div class="row"><div><div class="name">${s.name}</div>
        <div class="meta">入荷 ${s.waves.join(" → ")}（計${total}個）</div></div>
        <div class="num">${total}</div></div>`;
    })
    .join("");

  const eq = $("equip");
  eq.innerHTML = "";
  CONFIG.equipment.forEach((e) => {
    const row = document.createElement("div");
    row.className = "row";
    const cur = state.plan.equipment[e.id];
    row.innerHTML = `<div><div class="name">${e.name}</div>
      <div class="meta">${e.stage}の処理能力 +${e.near}（近い区画）／ +${e.far}（遠い区画）</div></div>`;
    const wrap = document.createElement("div");
    wrap.className = "chips";
    [["near", "近い区画"], ["far", "遠い区画"]].forEach(([v, label]) => {
      const b = document.createElement("button");
      b.className = "tiny " + (cur === v ? "sel" : "");
      b.textContent = label;
      b.onclick = () => { state.plan.equipment[e.id] = v; renderPrep(); };
      wrap.appendChild(b);
    });
    row.appendChild(wrap);
    eq.appendChild(row);
  });

  const mb = $("members");
  mb.innerHTML = CONFIG.staff
    .map((s) => `<div class="row"><div><div class="name">${s.name}</div>
      <div class="meta">${s.home}担当・${s.tag}${s.float ? "（毎ターン行き先を選べる）" : ""}</div></div>
      <div class="num">${s.float ? "応援" : s.home}</div></div>`)
    .join("");
}

function startShift() {
  state.sim = createShift(state.shiftIdx);
  state.plan.assignments = [];
  for (let t = 0; t < CONFIG.turns; t++) {
    const a = {};
    CONFIG.staff.forEach((s) => (a[s.id] = s.home));
    state.plan.assignments.push(a);
  }
  state.selected = null;
  state.lastResult = null;
  $("runShift").textContent = CONFIG.shifts[state.shiftIdx].name;
  $("flow").textContent = "";
  $("assignHint").textContent = "応援を動かす人をタップ → 行き先をタップ";
  show("run");
  renderRun();
}

function currentAssign() {
  return state.plan.assignments[state.sim.turn] || {};
}

function renderRun() {
  const t = state.sim.turn + 1;
  $("runTurn").textContent = `${t} / ${CONFIG.turns} ターン`;
  const cap = capacities(state.plan, t);
  const wave = state.sim.shift.waves[t - 1] || 0;
  $("runScore").textContent = state.sim.done.filter((p) => p.shippedAt - p.arrived <= CONFIG.deadlineTurns).length;

  const wrap = $("stages");
  wrap.innerHTML = "";
  STAGES.forEach((stage, i) => {
    const q = state.sim.queues[stage].length;
    const c = cap[stage];
    const over = q > c;
    const el = document.createElement("div");
    el.className = "stage" + (over ? " hot" : "");
    const pct = Math.min(100, c ? Math.round((q / Math.max(c, 1)) * 100) : 0);
    el.innerHTML = `<div class="row"><div>
        <div class="name">${stage}${stage === "入荷" && wave ? `（今回+${wave}）` : ""}</div>
        <div class="meta">処理上限 ${c} 個 / ターン</div></div>
        <div class="num">${q}</div></div>
        <div class="bar ${over ? "over" : ""}"><i style="width:${pct}%"></i></div>`;
    wrap.appendChild(el);
  });

  const chips = $("staffChips");
  chips.innerHTML = "";
  CONFIG.staff.forEach((s) => {
    const b = document.createElement("button");
    b.className = "chip" + (state.selected === s.id ? " sel" : "");
    b.innerHTML = `${s.name}<small>${currentAssign()[s.id] || s.home}</small>`;
    b.onclick = () => { state.selected = s.id; renderRun(); };
    chips.appendChild(b);
  });

  if (state.selected) {
    const hint = $("assignHint");
    hint.textContent = "行き先をタップ（" + CONFIG.staff.find((s) => s.id === state.selected).name + "）";
    const row = document.createElement("div");
    row.className = "chips";
    STAGES.forEach((st) => {
      const b = document.createElement("button");
      b.className = "tiny";
      b.textContent = st + "へ";
      b.onclick = () => {
        currentAssign()[state.selected] = st;
        state.selected = null;
        renderRun();
      };
      row.appendChild(b);
    });
    $("staffChips").appendChild(row);
  }
}

function step() {
  if (state.sim.turn >= CONFIG.turns) return;
  const t = state.sim.turn + 1;
  const before = TOTALS();
  const entry = stepShift(state.sim, state.plan);
  const parts = STAGES.map((s) => `${s}${entry.moved[s]}`);
  $("flow").textContent = `T${entry.turn}: ${parts.join(" → ")}${entry.chain ? ` ／ 雪崩 ${entry.chain}個が一気に流れた` : ""}`;
  $("runScore").textContent = state.sim.done.filter((p) => p.shippedAt - p.arrived <= CONFIG.deadlineTurns).length;
  if (state.sim.turn >= CONFIG.turns) {
    state.lastResult = finishShift(state.sim);
    setTimeout(() => renderSettle(), 420);
  } else {
    renderRun();
  }
}

function TOTALS() {
  return STAGES.reduce((a, s) => a + state.sim.queues[s].length, 0);
}

function renderSettle() {
  const r = state.lastResult;
  $("stOnTime").textContent = `${r.shippedOnTime} / ${r.total}`;
  $("stLeft").textContent = `${r.leftover}`;
  const max = Math.max(1, ...r.heatmap.flat());
  const heat = $("heat");
  heat.innerHTML = `<div class="h"></div>` + r.heatmap.map((_, i) => `<div class="h">T${i + 1}</div>`).join("");
  STAGES.forEach((stage, si) => {
    heat.appendChild(Object.assign(document.createElement("div"), { className: "h", textContent: stage }));
    r.heatmap.forEach((row) => {
      const v = row[si];
      const d = document.createElement("div");
      d.className = "v" + (v >= max * 0.66 && v > 0 ? " hi" : "");
      d.textContent = v;
      heat.appendChild(d);
    });
  });
  $("diag").textContent = diagnose(r);
  $("rewardOut").textContent = "";
  $("next").style.display = state.shiftIdx < CONFIG.shifts.length - 1 ? "" : "none";
  show("settle");
}

$("start").onclick = startShift;
$("go").onclick = step;
$("undo").onclick = () => {
  const a = currentAssign();
  CONFIG.staff.forEach((s) => (a[s.id] = s.home));
  state.selected = null;
  renderRun();
};
$("retry").onclick = startShift;
$("next").onclick = () => { state.shiftIdx += 1; renderPrep(); show("prep"); };
$("reward").onclick = () => {
  $("rewardOut").textContent = "リワード広告（想定）: 診断に「どの工程を何個減らせば間に合うか」の1行を追加表示。";
};

renderPrep();
show("prep");

// 画面確認用: index.html?auto=run / ?auto=settle でその画面を直接開く
const auto = new URLSearchParams(location.search).get("auto");
if (auto === "run") {
  startShift();
} else if (auto === "settle") {
  state.plan.equipment = { e1: "far", e2: "far" };
  startShift();
  for (let i = 0; i < CONFIG.turns; i++) step();
}
