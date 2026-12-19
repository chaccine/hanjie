import { nearestJoint, stepTemperature } from "./physics.js";
import { inspectBoard } from "./scoring.js";

export const IRON_TEMPS = Object.freeze([320, 350, 380, 415]);

function isRecord(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && !Object.isFrozen(value);
}

function jointById(state, id) {
  if (!Number.isInteger(id) || id < 0 || !Array.isArray(state?.joints))
    return null;
  const j = state.joints.find((joint) => joint?.id === id);
  return isRecord(j) ? j : null;
}

function repairInfo(state) {
  if (!isRecord(state)) return null;
  if (state.repair == null) {
    state.repair = {
      active: state.phase === "repair",
      attempts: 0,
      usedWick: false,
      usedFlux: false,
    };
  }
  const attempts = state.repair.attempts ?? 0;
  return isRecord(state.repair) && Number.isInteger(attempts) && attempts >= 0
    ? state.repair
    : null;
}

export function setIronTemp(state, temp) {
  if (!isRecord(state) || !["number", "string"].includes(typeof temp)) return false;
  const value = Number(temp);
  if (!IRON_TEMPS.includes(value)) return false;
  state.ironTemp = value;
  return true;
}

export function setTool(state, tool) {
  if (!isRecord(state) || !["iron", "wick", "flux"].includes(tool)) return false;
  state.tool = tool;
  return true;
}

export function applyFlux(state, jointId) {
  const j = jointById(state, jointId);
  if (!j || !Number.isFinite(j.flux) || !Number.isFinite(j.oxidized)) return false;
  const repair = repairInfo(state);
  if (!repair) return false;
  j.flux = Math.min(1, j.flux + 0.6);
  j.oxidized *= 0.3;
  repair.usedFlux = true;
  return true;
}

// 与原桥连判定保持相同的距离和起桥阈值。另一脚本身仍有过量锡时保留其故障。
function clearBridge(j, joints) {
  j.bridge = false;
  const neighbor = nearestJoint(j, joints);
  if (
    neighbor?.bridge &&
    neighbor.tin <= 1.85 &&
    Math.hypot(neighbor.x - j.x, neighbor.y - j.y) < 90
  ) {
    neighbor.bridge = false;
  }
}

export function stepWick(state, dt) {
  if (
    state?.tool !== "wick" ||
    !Number.isFinite(dt) ||
    dt <= 0 ||
    !(state.input?.left || state.input?.touchHeat) ||
    !IRON_TEMPS.includes(state.ironTemp ?? 415)
  ) return false;
  const j = state.active;
  if (
    !j ||
    jointById(state, j.id) !== j ||
    !Number.isFinite(j.wickTime) ||
    !Number.isFinite(j.temp) ||
    !Number.isFinite(j.tin) ||
    !Number.isFinite(j.damage) ||
    (j.settled && j.damage >= 2)
  ) return false;
  const repair = repairInfo(state);
  if (!repair) return false;

  repair.usedWick = true;
  state.started = true;
  state.lastJoint = j;
  j.settled = false;
  j.quality = null;
  j.wickTime += dt;
  stepTemperature(j, dt, true, state.ironTemp ?? 415);
  if (j.temp >= 230) {
    j.tin = Math.max(0, j.tin - 0.9 * dt);
    if (j.tin <= 1.4) clearBridge(j, state.joints);
  }
  return true;
}

export function canRework(joint) {
  return joint?.settled === true && Number.isFinite(joint.damage) &&
    joint.damage >= 0 && joint.damage < 2;
}

export function beginRework(state, jointId) {
  if (state?.phase !== "repair") return false;
  const j = jointById(state, jointId);
  if (!canRework(j) || !Number.isInteger(j.reworked ?? 0)) return false;
  const repair = repairInfo(state);
  if (!repair) return false;
  Object.assign(j, {
    settled: false,
    quality: null,
    peak: 25,
    heat: 0,
    contact: 0,
    damage: 0,
    overTime: 0,
    thermalSum: 0,
    thermalMass: 0,
    wet: 0,
    dragTouched: false,
    reworked: (j.reworked ?? 0) + 1,
  });
  repair.attempts = (repair.attempts ?? 0) + 1;
  return true;
}

export function enterRepair(state) {
  if (
    state?.phase !== "power" ||
    !Number.isFinite(state.powerTime) ||
    state.powerTime < 4.5 ||
    state.result?.success !== false ||
    state.result.timedOut
  ) return false;
  const repair = repairInfo(state);
  if (!repair) return false;
  state.phase = "repair";
  repair.active = true;
  state.tool = "iron";
  return true;
}

export function finishRepair(state) {
  if (
    state?.phase !== "repair" ||
    !Array.isArray(state.joints) ||
    !state.joints.length ||
    !state.joints.every((j) => j?.settled === true) ||
    !Number.isInteger(state.powerRuns ?? 1) ||
    !Number.isFinite(state.level?.par) ||
    !Number.isFinite(state.elapsed) ||
    !Number.isFinite(state.maxCombo)
  ) return false;
  const repair = repairInfo(state);
  if (!repair) return false;
  state.result = inspectBoard(state);
  state.phase = "power";
  repair.active = false;
  state.powerTime = 0;
  state.powerStage = 0;
  state.powerRuns = (state.powerRuns ?? 1) + 1;
  return true;
}
