import assert from "node:assert/strict";
import test from "node:test";
import { LEVELS, makeJoints } from "../js/levels.js";
import { qualityOf, stepPhysics } from "../js/physics.js";
import { inspectBoard } from "../js/scoring.js";
import { loadSettings, saveSettings, loadProgress } from "../js/storage.js";
import {
  IRON_TEMPS, setIronTemp, setTool, applyFlux, stepWick, canRework,
  beginRework, enterRepair, finishRepair,
} from "../js/repair.js";

function board(level = LEVELS[0]) {
  return {
    level, joints: makeJoints(level.parts), phase: "play", tool: "iron",
    input: {}, active: null, elapsed: 0, combo: 0, maxCombo: 0, powerRuns: 0,
    repair: { active: false, attempts: 0, usedFlux: false, usedWick: false },
  };
}

// 与工作台相同的 10 ms 输入步进，返回结算回调次数。
function drive(state, id, seconds, heat = false, feed = false, touch = false) {
  state.active = state.joints[id] ?? null;
  state.input = touch ? { touchHeat: heat, touchFeed: feed } : { left: heat, right: feed };
  let count = 0;
  for (let i = 0; i < Math.round(seconds * 100); i++) {
    if (state.phase === "play" && state.started) state.elapsed += 0.01;
    stepWick(state, 0.01);
    stepPhysics(state, 0.01, (j) => {
      count++;
      state.combo = j.quality === "完美" ? state.combo + 1 : 0;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
    });
  }
  return count;
}

function solder(state, id, preheat = 2.3, feed = 1.55) {
  drive(state, id, preheat, true);
  drive(state, id, feed, true, true);
  drive(state, -1, 2);
}

function excess(state, id) {
  drive(state, id, 2.3, true);
  for (let i = 0; i < 90; i++)
    drive(state, id, 0.05, state.joints[id].temp < 340, true);
  drive(state, -1, 3);
}

function power(state, timedOut = false) {
  state.phase = "power";
  state.powerRuns++;
  state.powerTime = 4.5;
  state.result = inspectBoard(state, timedOut);
  return state.result;
}

function checkFault(fault, joint, code) {
  assert.deepEqual(Object.keys(fault).sort(),
    ["code", "hint", "jointId", "name", "part", "severity"]);
  assert.equal(fault.jointId, joint?.id ?? null);
  assert.equal(fault.part, joint?.part ?? null);
  if (joint) assert.equal(fault.name, joint.name);
  assert.equal(fault.code, code);
  assert.equal(fault.severity, code === "excess" ? "warning" : "error");
  assert.match(fault.hint, /[一-龥]/);
}

test("四档温度峰值递增，默认与显式 415°C 逐位相同", () => {
  assert.deepEqual(IRON_TEMPS, [320, 350, 380, 415]);
  const original = board();
  const j = original.joints[0];
  for (const key of ["flux", "oxidized", "reworked", "wickTime"]) assert.equal(j[key], 0);
  solder(original, 0);
  const runs = IRON_TEMPS.map((temp) => {
    const s = board();
    assert.equal(setIronTemp(s, String(temp)), true);
    assert.equal(s.ironTemp, temp);
    solder(s, 0);
    return s.joints[0];
  });
  assert.deepEqual(j, runs[3]);
  assert.ok(Math.abs(j.peak - 370.2920467543061) < 1e-12);
  assert.ok(Math.abs(j.tin - 0.8215) < 1e-12);
  assert.deepEqual(runs.map((r) => r.quality), ["冷焊", "良好", "完美", "完美"]);
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i].peak > runs[i - 1].peak);
  const { flux, oxidized, ...legacy } = j;
  assert.equal(qualityOf(legacy), j.quality);
});

test("助焊剂加速润湿，覆盖度封顶且抑制氧化", () => {
  const plain = board(), treated = board();
  assert.ok(applyFlux(treated, 0));
  assert.equal(treated.joints[0].flux, 0.6);
  assert.ok(applyFlux(treated, 0));
  assert.equal(treated.joints[0].flux, 1);
  assert.ok(treated.repair.usedFlux);
  for (const s of [plain, treated]) {
    drive(s, 0, 2.3, true);
    drive(s, 0, 0.2, true, true);
  }
  assert.ok(treated.joints[0].wet > plain.joints[0].wet);
  for (const s of [plain, treated]) {
    drive(s, 0, 1.3, true, true);
    drive(s, -1, 2);
  }
  const oxide = plain.joints[0].oxidized;
  assert.ok(oxide > 0 && oxide < 0.1);
  assert.equal(treated.joints[0].oxidized, 0);
  assert.ok(plain.joints[0].settled && applyFlux(plain, 0));
  assert.equal(plain.joints[0].oxidized, oxide * 0.3);
});

test("长时间高温氧化降低润湿上限，380°C 不会过热", () => {
  const s = board();
  setIronTemp(s, 380);
  drive(s, 0, 30, true);
  drive(s, 0, 1.55, true, true);
  drive(s, -1, 3);
  const j = s.joints[0];
  assert.equal(j.damage, 0);
  assert.equal(j.oxidized, 1);
  assert.ok(j.wet <= 0.5);
  assert.equal(j.quality, "冷焊");
});

test("吸锡带按选定温度加热，不重复升温或送锡，触屏有效", () => {
  for (const temp of IRON_TEMPS) {
    const iron = board(), wick = board();
    setIronTemp(iron, temp);
    setIronTemp(wick, temp);
    assert.ok(setTool(wick, "wick"));
    drive(iron, 0, 2.5, true);
    drive(wick, 0, 2.5, true, true, true);
    assert.equal(wick.joints[0].temp, iron.joints[0].temp);
    assert.equal(wick.joints[0].tin, 0);
    assert.ok(Math.abs(wick.joints[0].wickTime - 2.5) < 1e-12);
    assert.ok(wick.repair.usedWick);
  }
});

test("LED 桥连 → 230°C 起吸锡 → 冷却重判 → 补焊复测", () => {
  const s = board(LEVELS[1]);
  excess(s, 0);
  solder(s, 1);
  const j = s.joints[0], tin = j.tin;
  assert.ok(j.bridge && tin > 1.85);
  checkFault(power(s).faults[0], j, "bridge");
  assert.equal(s.result.success, false);
  assert.ok(enterRepair(s));
  assert.ok(s.repair.active);
  assert.equal(s.tool, "iron");
  const elapsed = s.elapsed;
  setTool(s, "wick");
  drive(s, 0, 1, true);
  assert.ok(j.temp < 230);
  assert.equal(j.tin, tin);
  drive(s, 0, 1, true);
  assert.ok(j.temp >= 230 && j.tin < tin && j.bridge);
  const hotTin = j.tin;
  drive(s, 0, 1.8, true);
  assert.ok(Math.abs(hotTin - j.tin - 1.8 * 0.9) < 1e-12);
  assert.ok(j.tin > 0 && j.tin <= 1.4);
  assert.ok(s.joints.every((joint) => !joint.bridge));
  assert.equal(finishRepair(s), false);
  assert.equal(drive(s, -1, 0.2), 0);
  assert.ok(j.temp >= 180 && !j.settled);
  assert.equal(drive(s, -1, 2.8), 1);
  assert.equal(j.quality, "冷焊");
  assert.ok(beginRework(s, 0));
  setTool(s, "iron");
  solder(s, 0);
  assert.equal(j.quality, "完美");
  assert.equal(s.elapsed, elapsed);
  assert.ok(finishRepair(s));
  assert.equal(s.phase, "power");
  assert.equal(s.repair.active, false);
  assert.equal(s.powerRuns, 2);
  assert.equal(s.powerTime, 0);
  assert.equal(s.powerStage, 0);
  assert.ok(s.result.success);
  assert.deepEqual(s.result.faults, []);
  assert.equal(s.result.repairPenalty, 3);
});

test("吸空后换工具仍能冷却结算，锡量下限为零", () => {
  const s = board();
  solder(s, 0);
  setTool(s, "wick");
  drive(s, 0, 3, true);
  assert.equal(s.joints[0].tin, 0);
  setTool(s, "iron");
  assert.equal(drive(s, -1, 3), 1);
  assert.equal(s.joints[0].quality, "冷焊");
});

test("两脚都有独立桥连时，仅在相邻脚不再满足起桥条件后一起清除", () => {
  const s = board(LEVELS[1]);
  excess(s, 0);
  excess(s, 1);
  power(s);
  assert.ok(enterRepair(s));
  setTool(s, "wick");
  drive(s, 0, 2.3, true);
  drive(s, -1, 3);
  const [a, b] = s.joints;
  assert.ok(a.tin > 1.4 && a.tin <= 1.85 && a.bridge);
  assert.ok(b.tin > 1.85 && b.bridge);
  drive(s, 1, 3, true);
  drive(s, -1, 3);
  assert.ok(b.tin <= 1.4 && !a.bridge && !b.bridge);
  assert.ok(finishRepair(s));
  assert.ok(s.result.success);
  checkFault(s.result.faults[0], a, "excess");
});

test("冷焊返修保留锡量，空闲帧不会提前结算", () => {
  const s = board();
  solder(s, 0, 1.7, 0.25);
  solder(s, 1);
  const j = s.joints[0], tin = j.tin;
  checkFault(power(s).faults[0], j, "cold");
  s.powerTime = 4.49;
  assert.equal(enterRepair(s), false);
  s.powerTime = 4.5;
  assert.ok(enterRepair(s));
  assert.ok(canRework(j) && beginRework(s, 0));
  assert.equal(beginRework(s, 0), false);
  assert.equal(j.reworked, 1);
  assert.equal(j.tin, tin);
  assert.equal(j.peak, 25);
  for (const key of ["heat", "damage", "overTime", "thermalSum", "thermalMass", "wet"])
    assert.equal(j[key], 0);
  assert.equal(drive(s, -1, 2), 0);
  assert.equal(j.quality, null);
  assert.equal(finishRepair(s), false);
  solder(s, 0);
  assert.equal(j.quality, "完美");
  assert.ok(finishRepair(s));
  assert.ok(s.result.success);
  s.powerTime = 5;
  assert.equal(enterRepair(s), false);
});

test("多次返修每次扣 3 分，封顶 15 分，按扣分后总分计星", () => {
  const s = board();
  solder(s, 0, 1.7, 0.25);
  solder(s, 1);
  power(s);
  assert.ok(enterRepair(s));
  for (let i = 1; i <= 6; i++) {
    assert.ok(beginRework(s, 0));
    if (i < 6) {
      drive(s, 0, 1.7, true);
      drive(s, -1, 3);
    } else solder(s, 0);
    assert.equal(inspectBoard(s).repairPenalty, Math.min(15, i * 3));
  }
  assert.equal(s.repair.attempts, 6);
  assert.ok(finishRepair(s));
  const original = inspectBoard({ ...s, repair: undefined });
  assert.equal(original.repairPenalty, 0);
  assert.equal(original.stars, 3);
  assert.equal(s.result.total, original.total - 15);
  assert.equal(s.result.stars, 2);
});

test("可修复的烧损可反复复测，返修扣分不会产生负总分", () => {
  const s = board();
  for (const id of [0, 1]) {
    if (id === 1) drive(s, -1, 140);
    drive(s, id, 6.5, true);
    drive(s, -1, 3);
  }
  assert.equal(power(s).total, 2);
  assert.ok(enterRepair(s));
  const j = s.joints[0];
  assert.ok(j.damage >= 1 && j.damage < 2 && canRework(j));
  assert.ok(beginRework(s, 0));
  assert.equal(j.damage, 0);
  drive(s, 0, 6.5, true);
  drive(s, -1, 3);
  assert.ok(finishRepair(s));
  assert.equal(s.result.total, 0);
  assert.equal(s.result.success, false);
  assert.equal(enterRepair(s), false);
  s.powerTime = 4.5;
  assert.ok(enterRepair(s));
  for (const id of [0, 1]) {
    assert.ok(beginRework(s, id));
    solder(s, id);
  }
  assert.ok(finishRepair(s));
  assert.equal(s.powerRuns, 3);
  assert.equal(s.result.repairPenalty, 9);
  assert.ok(s.result.success);
});

test("过热彻底烧损不能返修或吸锡，超时和未完成可定位", () => {
  const s = board();
  drive(s, 0, 8, true);
  drive(s, -1, 3);
  const faults = power(s, true).faults;
  checkFault(faults[0], null, "timeout");
  checkFault(faults[1], s.joints[0], "overheat");
  checkFault(faults[2], s.joints[1], "incomplete");
  assert.equal(enterRepair(s), false);
  assert.equal(canRework(s.joints[0]), false);
  solder(s, 1);
  power(s);
  assert.ok(enterRepair(s));
  assert.equal(beginRework(s, 0), false);
  setTool(s, "wick");
  drive(s, 0, 1, true);
  assert.equal(s.joints[0].wickTime, 0);
});

test("电阻锡过多仅警告，原评分字段保持不变", () => {
  const s = board();
  excess(s, 0);
  solder(s, 1);
  const { faults, repairPenalty, ...old } = inspectBoard(s);
  checkFault(faults[0], s.joints[0], "excess");
  assert.equal(repairPenalty, 0);
  assert.deepEqual(old, {
    success: true, reasons: [], warnings: ["R1 左脚 锡量过多，连接不稳定"],
    quality: 49, speed: 20, combo: 5, total: 74, stars: 2, timedOut: false,
  });
});

test("非法参数和不允许的阶段安全返回 false，不修改状态", () => {
  const s = board();
  const before = structuredClone(s);
  for (const invalid of [null, undefined, {}, NaN, -1, 999, "bad", Symbol()]) {
    assert.equal(setIronTemp(s, invalid), false);
    assert.equal(setTool(s, invalid), false);
    assert.equal(applyFlux(s, invalid), false);
    assert.equal(canRework(invalid), false);
    assert.equal(beginRework(s, invalid), false);
    assert.equal(stepWick(invalid, 1), false);
    assert.equal(enterRepair(invalid), false);
    assert.equal(finishRepair(invalid), false);
  }
  assert.equal(setIronTemp(null, 350), false);
  assert.equal(setTool(null, "iron"), false);
  assert.equal(applyFlux(null, 0), false);
  assert.equal(stepWick(s, 1), false);
  assert.equal(beginRework(s, 0), false);
  assert.equal(enterRepair(s), false);
  assert.equal(finishRepair(s), false);
  assert.deepEqual(s, before);
  setTool(s, "wick");
  assert.equal(stepWick(s, 1), false);
  s.active = s.joints[0];
  s.input = { left: true };
  for (const dt of [0, -1, Infinity, NaN, "1"]) assert.equal(stepWick(s, dt), false);
  assert.equal(s.repair.usedWick, false);
});

test("设置损坏整组降级，读写与进度隔离，存储受限时不抛错", () => {
  const key = "hanjie_settings_v1", progressKey = "hanjie_progress_v2";
  const progress = JSON.stringify([{ stars: 3, best: 98 }]);
  const values = new Map([[progressKey, progress]]);
  const defaults = { ironTemp: 415, tool: "iron" };
  const chosen = { ironTemp: 350, tool: "wick" };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const accessed = new Set();
  const storage = {
    getItem(k) { accessed.add(k); return values.get(k) ?? null; },
    setItem(k, value) { accessed.add(k); values.set(k, value); },
  };
  try {
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
    assert.deepEqual(loadSettings(), defaults);
    saveSettings(chosen);
    assert.deepEqual(loadSettings(), chosen);
    for (const raw of ["{", "null", "[]", '{"ironTemp":320}',
      '{"ironTemp":"350","tool":"flux"}', '{"ironTemp":350,"tool":"bad"}',
      '{"ironTemp":410,"tool":"wick"}']) {
      values.set(key, raw);
      assert.deepEqual(loadSettings(), defaults);
    }
    saveSettings({ ironTemp: 350, tool: "bad" });
    assert.deepEqual(loadSettings(), defaults);
    assert.deepEqual([...accessed], [key]);
    assert.equal(values.get(progressKey), progress);
    assert.deepEqual(loadProgress()[0], { stars: 3, best: 98 });
    storage.getItem = storage.setItem = () => { throw new Error("禁用存储"); };
    assert.doesNotThrow(() => saveSettings(chosen));
    assert.deepEqual(loadSettings(), defaults);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
});
