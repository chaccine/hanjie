// 用焊点质量模拟电路连续性；问题始终定位到元件与具体引脚。
export function inspectBoard(state, timedOut = false) {
  const reasons = [];
  const warnings = [];
  const faults = [];
  function report(j, code, message, hint) {
    const warning = code === "excess";
    (warning ? warnings : reasons).push(message);
    faults.push({
      jointId: j?.id ?? null,
      part: j?.part ?? null,
      name: j?.name ?? "限时急修",
      code,
      severity: warning ? "warning" : "error",
      hint,
    });
  }
  if (timedOut)
    report(null, "timeout", "急修时间耗尽，未能按时完成交付", "重新开始本关，预留冷却时间");
  for (const j of state.joints) {
    if (!j.settled)
      report(j, "incomplete", `${j.name} 未完成，电路断开`, "加热送锡，松手等待冷却");
    else if (j.bridge)
      report(j, "bridge", `${j.name} 连锡桥连，触发短路保护`, "用吸锡带吸走多余焊锡，再补焊");
    else if (j.quality === "过热")
      report(j, "overheat", `${j.name} 过热，焊盘烧损`,
        j.damage >= 2 ? "焊盘已彻底烧损，请重新开始本关" : "降低温度，缩短加热时间后补焊");
    else if (j.quality === "冷焊")
      report(j, "cold", `${j.name} 冷焊，接触不良`, "涂助焊剂，充分预热后补焊");
    else if (j.quality === "锡过多")
      report(j, "excess", `${j.name} 锡量过多，连接不稳定`, "用吸锡带吸走多余焊锡");
  }
  const quality = Math.round(
    (state.joints.reduce(
      (sum, j) =>
        sum +
        ({ 完美: 100, 良好: 80, 锡过多: 40, 冷焊: 15, 过热: 0 }[j.quality] ||
          0),
      0,
    ) /
      Math.max(1, state.joints.length)) *
      0.7,
  );
  const speed = Math.round(
    20 * Math.min(1, state.level.par / Math.max(state.elapsed, 1)),
  );
  const combo = Math.round(
    (10 * state.maxCombo) / Math.max(1, state.joints.length),
  );
  const repairPenalty = Math.min(15, 3 * (state.repair?.attempts ?? 0));
  const total = Math.max(0, quality + speed + combo - repairPenalty);
  const success = reasons.length === 0;
  const stars = success ? (total >= 90 ? 3 : total >= 70 ? 2 : 1) : 0;
  return {
    success,
    reasons,
    warnings,
    quality,
    speed,
    combo,
    total,
    stars,
    timedOut,
    faults,
    repairPenalty,
  };
}
