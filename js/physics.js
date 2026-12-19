export const COLORS = {
  完美: "#c0e49a",
  良好: "#c5d6b6",
  冷焊: "#b7c6cf",
  锡过多: "#f0ba74",
  过热: "#f48663",
};
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// 单次线性查找，不在每一帧排序或分配邻居数组。
export function nearestJoint(joint, joints) {
  let nearest = null;
  let distance = Infinity;
  for (const candidate of joints) {
    if (candidate === joint) continue;
    const d = Math.hypot(candidate.x - joint.x, candidate.y - joint.y);
    if (d < distance) {
      distance = d;
      nearest = candidate;
    }
  }
  return nearest;
}

// 轻微氧化不影响原有润湿，持续高温超过半量后才逐渐降低上限。
function wetLimit(j) {
  return 1 - Math.max(0, (j.oxidized ?? 0) - 0.5);
}

// 第一阶段五种判定的阈值原样保留。
export function qualityOf(joint) {
  const j = joint;
  const avg = j.thermalMass ? j.thermalSum / j.thermalMass : 0;
  const wet = Math.min(j.wet, wetLimit(j));
  if (j.damage >= 1 || j.peak > 397) return "过热";
  if (j.tin > 1.4) return "锡过多";
  if (j.tin < 0.55 || avg < 282 || wet < 0.62 || j.heat < 1.6) return "冷焊";
  if (
    j.tin >= 0.68 &&
    j.tin <= 1.25 &&
    avg >= 295 &&
    j.peak >= 300 &&
    j.peak <= 380 &&
    wet >= 0.78 &&
    j.heat <= 5.5
  )
    return "完美";
  return "良好";
}

// 烙铁与吸锡带共用一次接触、热惯性和高温损伤计算。
export function stepTemperature(j, dt, heat, ironTemp = 415) {
  j.contact += (Number(heat) - j.contact) * (1 - Math.exp(-dt / 0.12));
  if (j.settled) {
    j.temp = 25 + (j.temp - 25) * Math.exp(-dt * 0.75);
    return;
  }
  if (heat) j.heat += dt;
  const target = 25 + (ironTemp - 25) * j.contact;
  j.temp = target + (j.temp - target) * Math.exp(-dt * (heat ? 0.58 : 0.75));
  j.peak = Math.max(j.peak, j.temp);
  if (j.temp > 385) {
    j.overTime += dt;
    j.damage = Math.min(2, j.damage + (dt * (j.temp - 385)) / 19);
  }
  if (j.temp > 350) {
    const exposure = dt * 0.04 * (1 - (j.flux ?? 0));
    j.oxidized = Math.min(1, (j.oxidized ?? 0) + exposure);
  }
}

// 吸锡带接触时由 stepWick 单独加热，移开后仍在这里冷却、结算。
export function stepPhysics(state, dt, onSettle) {
  const { joints, active, input } = state;
  const heating = Boolean(input.left || input.touchHeat);
  const iron = (state.tool ?? "iron") === "iron";
  const feeding = iron && Boolean(input.right || input.space || input.touchFeed);
  for (const j of joints) {
    if (state.tool === "wick" && j === active && heating && !j.settled)
      continue;
    const on = iron && j === active && !j.settled;
    const heat = on && heating;
    stepTemperature(j, dt, heat, state.ironTemp ?? 415);
    if (!j.settled) {
      if (heat) {
        state.started = true;
        state.lastJoint = j;
      }
      if (heat && feeding && j.type === "ic") j.dragTouched = true;
      if (on && feeding && j.temp >= 250) {
        const amount = dt * 0.53;
        j.tin = Math.min(3, j.tin + amount);
        j.thermalSum += j.temp * amount;
        j.thermalMass += amount;
        state.lastJoint = j;
      }
      if (j.temp >= 245 && j.tin > 0) {
        const rate = 2.3 * (1 + 0.6 * (j.flux ?? 0));
        const limit = wetLimit(j);
        j.wet += (limit - j.wet) * (1 - Math.exp(-dt * rate));
        j.wet = Math.min(j.wet, limit);
      }
      const neighbor = j.tin > 1.85 && nearestJoint(j, joints);
      if (
        neighbor &&
        Math.hypot(neighbor.x - j.x, neighbor.y - j.y) < 90
      )
        j.bridge = true;
      // 返修保留的旧锡不能在首次加热前触发结算。吸空的焊点也要判定。
      if (
        !heat &&
        j.temp < 180 &&
        (!j.reworked || j.heat > 0) &&
        (j.tin >= 0.1 ||
          j.damage >= 1 ||
          j.wickTime > 0 ||
          (j.dragTouched && j.heat > 0.02))
      ) {
        j.quality = qualityOf(j);
        j.settled = true;
        onSettle(j);
      }
    }
  }
}
