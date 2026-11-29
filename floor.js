// ながれる！配送センター — 2D見下ろしフロア描画（v0.3.1）
// core_real.js の状態を読んで描くだけ。ゲームロジックは持たない。
const C = {
  ink: "#1c1c1a", muted: "#5f5f57", paper: "#f6f6f2", panel: "#ffffff",
  belt: "#26261f", beltRoller: "#4a4a41", floor: "#efece3", bay: "#e3ddcd",
  rack: "#d8d1c0", rackLine: "#c2b9a4",
  warn: "#a9401a", ok: "#2f5d3f",
  parcel: ["#3E6B6B", "#8A6A2F", "#4A5568"],
  staff: "#1c1c1a", staffMove: "#a9401a",
};

const STAGE_NAMES = ["入荷", "仕分け", "梱包", "出荷"];

const STAFF_NAMES = { azusa: "梓", nagi: "凪", toko: "透子", mashiro: "真白" };

export function createFloor(canvas) {
  const ctx = canvas.getContext("2d");
  const s = { canvas, ctx, boxes: [], staff: [], shipped: 0, flow: 0, maxBoxes: 12, geo: null };
  layout(s);
  return s;
}

function layout(s) {
  const w = s.canvas.clientWidth || 360;
  const h = s.canvas.clientHeight || 470;
  const pad = 12;
  const laneH = 28;
  const gap = 18;
  const top = 68;
  s.geo = {
    w, h, pad, laneH, gap,
    lanes: [0, 1, 2, 3].map((i) => {
      const leftToRight = i % 2 === 0;
      return {
        y: top + i * (laneH + gap),
        x0: leftToRight ? pad + 34 : w - pad - 34,
        x1: leftToRight ? w - pad - 34 : pad + 34,
        dir: leftToRight ? 1 : -1,
      };
    }),
  };
}

export function resizeFloor(s) {
  const dpr = window.devicePixelRatio || 1;
  const rect = s.canvas.getBoundingClientRect();
  s.canvas.width = Math.max(1, Math.round(rect.width * dpr));
  s.canvas.height = Math.max(1, Math.round(rect.height * dpr));
  s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout(s);
}

export function updateFloor(s, run, dt, cap) {
  for (const b of s.boxes) {
    const sp = 0.45 + Math.min(1.2, cap[STAGE_NAMES[b.stage]] / 2.5) * 0.5;
    b.t += dt * sp * 0.55;
    if (b.t >= 1) {
      if (b.stage < 3) { b.stage += 1; b.t = 0; }
      else b.done = true;
    }
  }
  const before = s.boxes.length;
  s.boxes = s.boxes.filter((b) => !b.done);
  s.shipped += before - s.boxes.length;
  s.flow += s.shipped; s.shipped = 0;

  for (let st = 0; st < 4; st++) {
    const want = Math.min(s.maxBoxes, run.queues[STAGE_NAMES[st]]);
    const have = s.boxes.filter((b) => b.stage === st);
    if (have.length < want) {
      for (let i = have.length; i < want; i++) {
        s.boxes.push({ stage: st, t: (i / Math.max(1, want)) * 0.8, color: C.parcel[(st + i) % 3] });
      }
    } else if (have.length > want) {
      const sorted = have.slice().sort((a, b) => b.t - a.t);
      for (let i = 0; i < have.length - want; i++) sorted[i].done = true;
      s.boxes = s.boxes.filter((b) => !b.done);
    }
  }

  const targets = run.plan && run.plan.assign
    ? Object.entries(run.plan.assign).map(([id, stageName]) => ({
        id, name: STAFF_NAMES[id] || id, stage: Math.max(0, STAGE_NAMES.indexOf(stageName)),
      }))
    : [
        { id: "s1", name: "佐野", stage: 0 }, { id: "s2", name: "三上", stage: 1 },
        { id: "s3", name: "小田", stage: 2 },
        { id: "s4", name: "応援", stage: Math.max(0, STAGE_NAMES.indexOf(run.floatAt)) },
      ];
  for (const t of targets) {
    let d = s.staff.find((x) => x.id === t.id);
    if (!d) { d = { id: t.id, name: t.name, x: null, y: null, moving: false }; s.staff.push(d); }
    const lane = s.geo.lanes[t.stage];
    const tx = lane.x0 + (lane.x1 - lane.x0) * 0.5;
    const ty = lane.y + s.geo.laneH / 2 + 4; // レーン内に置く（下のレーンに見えないように）
    if (d.x === null) { d.x = tx; d.y = ty; }
    const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy);
    const step = 150 * dt;
    if (dist > 1.5) { d.x += (dx / dist) * Math.min(step, dist); d.y += (dy / dist) * Math.min(step, dist); d.moving = true; }
    else d.moving = false;
  }
}

export function drawFloor(s, run, cap) {
  const { ctx, geo } = s;
  ctx.clearRect(0, 0, geo.w, geo.h);
  ctx.fillStyle = C.floor;
  ctx.fillRect(0, 0, geo.w, geo.h);

  // 床の目地（薄い線、装飾ではなく区画の手がかり）
  ctx.strokeStyle = "#e2ddd0";
  ctx.lineWidth = 1;
  for (let x = geo.pad; x < geo.w; x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 60); ctx.lineTo(x, geo.h - 8); ctx.stroke();
  }

  // 棚ラック（左右の壁際）
  drawRacks(ctx, geo);

  // ドック（上=入荷 / 下=出荷）
  drawDock(ctx, geo, true);
  drawDock(ctx, geo, false);

  // ベルト
  STAGE_NAMES.forEach((name, i) => {
    const lane = geo.lanes[i];
    const q = run.queues[name];
    const jammed = q > cap[name] * 6;
    const x = Math.min(lane.x0, lane.x1), wLane = Math.abs(lane.x1 - lane.x0);

    // 盤面
    ctx.fillStyle = C.belt;
    ctx.fillRect(x, lane.y, wLane, geo.laneH);
    if (jammed) {
      ctx.fillStyle = C.warn;
      ctx.fillRect(x, lane.y + geo.laneH - 3, wLane, 3);
    }
    // ローラー
    ctx.fillStyle = jammed ? C.warn : C.beltRoller;
    for (let rx = x + 5; rx < x + wLane - 4; rx += 14) ctx.fillRect(rx, lane.y + geo.laneH - 7, 7, 3);
    // 進行方向の山形
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    for (let ax = x + 14; ax < x + wLane - 10; ax += 26) {
      const d = lane.dir;
      ctx.beginPath();
      ctx.moveTo(ax, lane.y + geo.laneH / 2 - 5);
      ctx.lineTo(ax + 5 * d, lane.y + geo.laneH / 2);
      ctx.lineTo(ax, lane.y + geo.laneH / 2 + 5);
      ctx.stroke();
    }
    // 工程名の札
    const plateX = x;
    ctx.fillStyle = C.panel;
    ctx.fillRect(plateX, lane.y - 17, 54, 15);
    ctx.fillStyle = jammed ? C.warn : C.ink;
    ctx.font = "700 10px -apple-system, 'Hiragino Sans', sans-serif";
    ctx.fillText(name, plateX + 4, lane.y - 6);

    // 滞留バッジ
    if (jammed) {
      ctx.fillStyle = C.warn;
      const bx2 = x + wLane - 44;
      ctx.fillRect(bx2, lane.y - 17, 38, 15);
      ctx.fillStyle = "#fff";
      ctx.fillText("滞留", bx2 + 4, lane.y - 6);
    }

    // 搬送シュート（次工程への縦の接続）
    if (i < 3) {
      const nx = lane.x1;
      const ny = geo.lanes[i + 1].y;
      // 搬送シュート: 太い搬路＋側枠＋矢印
      ctx.fillStyle = "#9a917d";
      ctx.fillRect(nx - 8, lane.y + geo.laneH, 16, ny - (lane.y + geo.laneH));
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1;
      ctx.strokeRect(nx - 8.5, lane.y + geo.laneH + 0.5, 17, ny - (lane.y + geo.laneH) - 1);
      ctx.fillStyle = "#fff";
      ctx.fillRect(nx - 6, lane.y + geo.laneH + 6, 12, 3);
      ctx.beginPath(); ctx.moveTo(nx - 6, ny - 8); ctx.lineTo(nx, ny - 2); ctx.lineTo(nx + 6, ny - 8); ctx.fill();
    }
  });

  // 荷物
  for (const b of s.boxes) {
    const lane = geo.lanes[b.stage];
    const t = Math.min(1, Math.max(0, b.t));
    const x = lane.x0 + (lane.x1 - lane.x0) * t;
    const y = lane.y + geo.laneH / 2;
    ctx.fillStyle = b.color;
    ctx.fillRect(x - 7, y - 7, 14, 14);
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 6.5, y - 6.5, 13, 13);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(x - 7, y - 1, 14, 2);
  }

  // 束ね表示（レーンに収まらない分）
  STAGE_NAMES.forEach((name, i) => {
    const q = run.queues[name];
    if (q > s.maxBoxes) {
      const lane = geo.lanes[i];
      const x = lane.dir === 1 ? lane.x1 - 34 : lane.x0 + 2;
      ctx.fillStyle = C.ink;
      ctx.fillRect(x, lane.y + geo.laneH / 2 - 9, 32, 18);
      ctx.fillStyle = "#fff";
      ctx.font = "700 11px -apple-system, sans-serif";
      ctx.fillText(`×${q}`, x + 4, lane.y + geo.laneH / 2 + 4);
    }
  });

  // スタッフ（丸＋担当記号）
  for (const d of s.staff) {
    const col = d.moving ? C.staffMove : C.staff;
    // 体（肩）と頭
    ctx.fillStyle = col;
    ctx.fillRect(d.x - 7, d.y - 3, 14, 9);
    ctx.beginPath(); ctx.arc(d.x, d.y - 7, 4, 0, Math.PI * 2); ctx.fill();
    // 名札
    const name = d.name || (d.id === "s4" ? "応援" : d.id === "s1" ? "佐野" : d.id === "s2" ? "三上" : "小田");
    ctx.fillStyle = C.panel;
    ctx.fillRect(d.x + 8, d.y - 10, 26, 13);
    ctx.fillStyle = col;
    ctx.font = "700 9px -apple-system, sans-serif";
    ctx.fillText(name, d.x + 10, d.y);
  }
}

function drawDock(ctx, geo, isIn) {
  const y = isIn ? 44 : geo.h - 34;
  const w = geo.w - geo.pad * 2;
  ctx.fillStyle = C.bay;
  ctx.fillRect(geo.pad, y, w, 26);
  ctx.fillStyle = C.muted;
  ctx.font = "700 10px -apple-system, sans-serif";
  ctx.fillText(isIn ? "入荷ドック" : "出荷ドック", geo.pad + 6, y + 16);
  // 扉とトラック（上面視: 荷台＋キャブ＋車輪）
  for (let i = 0; i < 2; i++) {
    const bx = geo.pad + w - 132 + i * 66;
    ctx.fillStyle = C.panel;
    ctx.fillRect(bx, y + 3, 62, 20);
    ctx.strokeStyle = C.rackLine;
    ctx.strokeRect(bx + 0.5, y + 3.5, 61, 19);
    // 扉の番号
    ctx.fillStyle = C.muted;
    ctx.font = "700 9px -apple-system, sans-serif";
    ctx.fillText(String(i + 1), bx + 4, y + 16);
    // 荷台
    ctx.fillStyle = "#cbc4b3";
    ctx.fillRect(bx + 10, y + 5, 34, 15);
    ctx.strokeStyle = C.ink;
    ctx.strokeRect(bx + 10.5, y + 5.5, 33, 14);
    // キャブ
    ctx.fillStyle = "#b3ab97";
    ctx.fillRect(bx + 45, y + 7, 11, 11);
    // 車輪
    ctx.fillStyle = C.ink;
    ctx.fillRect(bx + 14, y + 20, 6, 3);
    ctx.fillRect(bx + 34, y + 20, 6, 3);
  }
}

function drawRacks(ctx, geo) {
  const racks = [
    { x: geo.pad - 6, y: 84, w: 26, h: geo.h - 190 },
    { x: geo.w - geo.pad - 20, y: 84, w: 26, h: geo.h - 190 },
  ];
  for (const r of racks) {
    ctx.fillStyle = C.rack;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = C.rackLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    for (let y = r.y + 16; y < r.y + r.h - 6; y += 22) {
      ctx.beginPath(); ctx.moveTo(r.x + 2, y); ctx.lineTo(r.x + r.w - 2, y); ctx.stroke();
      // 収納物（棚の中の箱）
      ctx.fillStyle = "#b7ae99";
      ctx.fillRect(r.x + 5, y + 4, 7, 8);
      ctx.fillRect(r.x + 14, y + 5, 7, 7);
      ctx.fillStyle = C.rack;
    }
  }
}
