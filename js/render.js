import { COLORS as colors, clamp, nearestJoint } from "./physics.js";
import { TYPES } from "./levels.js";
const TAU = Math.PI * 2;
// 沿用第一阶段 Canvas 材质、冷却高光与完美震动，静态 PCB 单独缓存。
export function createRenderer(state, canvas) {
  const ctx = canvas.getContext("2d");
  let width = 0,
    height = 0,
    scale = 1,
    centerY = 0,
    dpr = 1;
  const boardCache = document.createElement("canvas");
  const boardCtx = boardCache.getContext("2d");
  // 绘制圆角基底与描边。
  function rr(c, x, y, w, h, r, fill, stroke) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  // 绘制导线或铜走线。
  function line(c, points, color, w = 1) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  }
  // 绘制焊盘、光斑和烟雾轮廓。
  function ellipse(c, x, y, rx, ry, fill, stroke) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, TAU);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  // 统一画布中文字体与对齐。
  function text(c, str, x, y, size, color, align = "left") {
    c.font = `${size}px "Microsoft YaHei", sans-serif`;
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(str, x, y);
  }
  // 电路板局部坐标转为画布坐标。
  function boardPoint(x, y) {
    const a = -0.105;
    return {
      x: width / 2 + scale * (x * Math.cos(a) - y * Math.sin(a)),
      y: centerY + scale * (x * Math.sin(a) + y * Math.cos(a)),
    };
  }
  // 屏幕输入逆变换，保证缩放后仍准确接触。
  function localPoint(x, y) {
    const a = 0.105,
      dx = (x - width / 2) / scale,
      dy = (y - centerY) / scale;
    return {
      x: dx * Math.cos(a) - dy * Math.sin(a),
      y: dx * Math.sin(a) + dy * Math.cos(a),
    };
  }
  // 按视口和 DPR 更新画布分辨率及板缩放。
  function resize() {
    const r = canvas.getBoundingClientRect();
    width = r.width;
    height = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    scale = Math.min((width - 35) / 760, (height - 240) / 470);
    centerY = 98 + (height - 260) / 2;
    if (width < 400) {
      scale = Math.min((width - 18) / 760, (height - 290) / 520);
      centerY = 110 + (height - 310) / 2;
    }
    buildBoard();
  }
  // 构建含当前关卡标识的静态电路板。
  function buildBoard() {
    const factor = Math.max(1, Math.min(2, scale * dpr));
    boardCache.width = 800 * factor;
    boardCache.height = 530 * factor;
    const c = boardCtx;
    c.setTransform(factor, 0, 0, factor, 400 * factor, 265 * factor);
    rr(c, -352, -207, 704, 426, 20, "#07130d");
    rr(c, -350, -216, 700, 425, 18, "#233b22", "#72874e");
    const bg = c.createLinearGradient(-350, -216, 350, 210);
    bg.addColorStop(0, "#285944");
    bg.addColorStop(0.38, "#194a36");
    bg.addColorStop(1, "#0c2e22");
    rr(c, -350, -216, 700, 416, 16, bg, "#6d8e54");
    rr(c, -333, -200, 666, 382, 7, null, "#70966750");
    // 铜走线与过孔确定性生成，缓存在离屏画布中。
    for (let i = 0; i < 22; i++) {
      const x = -290 + i * 26;
      line(
        c,
        [
          [x, 160],
          [x, 138],
          [x + 28, 110],
          [x + 28, 25 + (i % 4) * 12],
          [x + 67, -14 + (i % 4) * 12],
          [x + 67, -166],
        ],
        i % 3 ? "#a5b15e45" : "#cad08a75",
        i % 4 === 0 ? 2 : 1.2,
      );
      for (const yy of [-166, 160]) {
        ellipse(c, x + (yy < 0 ? 67 : 0), yy, 4, 4, "#2b573a", "#c0bb7e");
        ellipse(c, x + (yy < 0 ? 67 : 0), yy, 1.7, 1.7, "#0b2419");
      }
    }
    for (const j of state.joints) {
      line(
        c,
        [
          [j.x, j.y],
          [j.x, j.y + 28],
          [j.x + 20, j.y + 48],
        ],
        "#aebb7188",
        3,
      );
    }
    for (let i = 0; i < 210; i++) {
      const x = -328 + ((i * 137) % 650),
        y = -190 + ((i * 71) % 360);
      ellipse(c, x, y, 0.6, 0.6, "#bde69a14");
    }
    for (const x of [-320, 320])
      for (const y of [-185, 170]) {
        ellipse(c, x, y, 13, 13, "#afaa6c", "#2b391d");
        ellipse(c, x, y, 8, 8, "#06140d", "#d1bd7b");
        ellipse(c, x - 1, y - 2, 5, 4, "#020905");
      }
    text(
      c,
      "焊接大师 / " +
        (state.mode === "sandbox" ? "自由实验板" : state.level.name),
      -285,
      -171,
      12,
      "#c6dfb399",
    );
    text(
      c,
      state.mode === "sandbox"
        ? "自由"
        : String((state.level?.id || 0) + 1).padStart(2, "0"),
      285,
      -155,
      26,
      "#b5ce9e70",
      "right",
    );
    text(c, "每个连接，都值得专注。", -285, 188, 10, "#b5ce9e88");
    text(
      c,
      `无铅工艺 / 恒温 ${state.ironTemp ?? 415}°C`,
      285,
      188,
      10,
      "#b5ce9e88",
      "right",
    );
    for (const part of state.parts) {
      text(
        c,
        part.name + " · " + part.value,
        part.x,
        part.y - (part.type === "ic" ? 77 : 67),
        11,
        "#d3dfb6",
        "center",
      );
    }
  }
  // 保留原型电阻的金属引脚与色环质感。
  function drawResistor(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = "#000a";
    ctx.shadowBlur = 9;
    ctx.shadowOffsetY = 8;
    line(
      ctx,
      [
        [-85, 0],
        [-64, -10],
        [-36, -10],
      ],
      "#6b7564",
      7,
    );
    line(
      ctx,
      [
        [36, -10],
        [64, -10],
        [85, 0],
      ],
      "#6b7564",
      7,
    );
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    line(
      ctx,
      [
        [-85, -2],
        [-63, -12],
        [-36, -12],
      ],
      "#d6dec1",
      2,
    );
    line(
      ctx,
      [
        [36, -12],
        [63, -12],
        [85, -2],
      ],
      "#d6dec1",
      2,
    );
    const g = ctx.createLinearGradient(0, -30, 0, 9);
    g.addColorStop(0, "#bc8d53");
    g.addColorStop(0.3, "#f2d79c");
    g.addColorStop(0.65, "#c3955b");
    g.addColorStop(1, "#684725");
    rr(ctx, -47, -31, 94, 39, 17, g, "#d4ac6e");
    ["#793822", "#8e3d28", "#3e3021", "#bd9a43"].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(-29 + i * 18, -30, 7, 37);
    });
    const gloss = ctx.createLinearGradient(0, -30, 0, 7);
    gloss.addColorStop(0, "#fff6ca00");
    gloss.addColorStop(0.28, "#fff6ca66");
    gloss.addColorStop(0.5, "#fff6ca00");
    gloss.addColorStop(1, "#0005");
    rr(ctx, -47, -31, 94, 39, 17, gloss);
    ctx.restore();
  }
  function getFaultIds() {
    const ids = new Set();
    const powerFailed =
      state.phase === "power" &&
      state.powerTime >= 4.5 &&
      state.result?.success === false;
    if (!powerFailed && state.phase !== "repair") return ids;
    const faults = state.result?.faults;
    if (Array.isArray(faults) && faults.length) {
      for (const f of faults) {
        if (f?.jointId !== null && Number.isInteger(f?.jointId))
          ids.add(f.jointId);
      }
      return ids;
    }
    for (const j of state.joints) {
      if (
        !j.settled ||
        j.bridge ||
        j.quality === "过热" ||
        j.quality === "冷焊" ||
        j.quality === "锡过多"
      )
        ids.add(j.id);
    }
    return ids;
  }

  // 保留五种焊点外观、熔融光泽与冷却过渡，并绘制助焊剂、故障高亮与 SMD/IC 精细焊盘。
  function drawJoint(j, faultIds) {
    const { active, sceneTime } = state;
    const isFault = faultIds.has(j.id);
    const isHighlighted = state.highlightedJoint === j.id;
    const isSmall = Boolean(j.small);
    ctx.save();
    if (isSmall) {
      ctx.translate(j.x, j.y);
      ctx.scale(0.68, 0.68);
      ctx.translate(-j.x, -j.y);
    }
    const { x, y, temp, tin } = j,
      selected = j === active,
      hot = clamp((temp - 200) / 210, 0, 1),
      liquid = clamp((temp - 175) / 120, 0, 1);
    if (j.damage > 0.1) {
      ellipse(ctx, x, y, 22 + j.damage * 6, 19 + j.damage * 5, "#15180fe0");
      ellipse(ctx, x + 3, y + 3, 17, 15, "#392c19");
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 4);
      ctx.quadraticCurveTo(x - 24, y - 11 - j.damage * 4, x - 12, y - 16);
      ctx.lineTo(x - 7, y - 7);
      ctx.closePath();
      ctx.fillStyle = "#96734b";
      ctx.fill();
    }
    // 助焊剂淡黄色松香薄膜
    const fluxAmt = j.flux ?? 0;
    if (fluxAmt > 0.01) {
      ctx.save();
      const fg = ctx.createRadialGradient(x, y, 6, x, y, 26 + fluxAmt * 6);
      fg.addColorStop(0, `rgba(246,225,118,${0.14 + fluxAmt * 0.22})`);
      fg.addColorStop(0.65, `rgba(229,198,86,${0.12 + fluxAmt * 0.18})`);
      fg.addColorStop(1, "rgba(218,180,70,0)");
      if (isSmall) {
        rr(ctx, x - 24, y - 20, 48, 40, 10, fg, `rgba(242,222,126,${fluxAmt * 0.4})`);
      } else {
        ellipse(ctx, x, y, 26 + fluxAmt * 5, 22 + fluxAmt * 4, fg, `rgba(242,222,126,${fluxAmt * 0.38})`);
      }
      ctx.restore();
    }
    if (hot > 0) {
      const glow = ctx.createRadialGradient(x, y, 2, x, y, 42);
      glow.addColorStop(0, `rgba(255,177,65,${hot * 0.55})`);
      glow.addColorStop(1, "#f9952400");
      ellipse(ctx, x, y, 42, 42, glow);
    }
    const pad = ctx.createLinearGradient(x - 14, y - 14, x + 14, y + 14);
    pad.addColorStop(0, "#f5dc97");
    pad.addColorStop(0.45, "#b39a50");
    pad.addColorStop(1, "#6d552c");
    if (isSmall) {
      // SMD/IC 圆角镀金贴片焊盘
      rr(ctx, x - 18, y - 15, 36, 30, 6, "#10281c", "#698761");
      rr(ctx, x - 15, y - 12, 30, 24, 4, pad, "#d6c486");
      rr(ctx, x - 12, y - 9, 24, 18, 3, "#14291d44", "#8a764188");
      if (j.type === "smd") {
        // 贴片阻容侧边金属端帽衬托
        rr(ctx, x - 9, y - 10, 18, 20, 2, "#8c9a8d55", "#cfd8c866");
      } else {
        // IC 焊盘锡膏基准条
        rr(ctx, x - 6, y - 10, 12, 20, 2, "#20362a66");
      }
    } else {
      ellipse(ctx, x, y, 17, 15, pad, "#bdb784");
      ellipse(ctx, x, y, 9, 8, "#14291d", "#736f43");
    }
    // 轻微氧化暗哑层
    const ox = j.oxidized ?? 0;
    if (ox > 0.15) {
      ctx.save();
      ctx.globalAlpha = clamp((ox - 0.15) * 0.55, 0, 0.48);
      if (isSmall) rr(ctx, x - 15, y - 12, 30, 24, 4, "#3b352c");
      else ellipse(ctx, x, y, 16, 14, "#3b352c");
      ctx.restore();
    }
    // 故障焊点醒目描边与选中十字瞄准框
    if (isFault || isHighlighted) {
      const pulse = 0.5 + 0.5 * Math.sin(sceneTime * 5.2 + j.id);
      ctx.save();
      const ringColor = isHighlighted
        ? "#ffd573"
        : `rgba(255,108,68,${0.62 + pulse * 0.35})`;
      ctx.lineWidth = isHighlighted ? 3.2 : 2.5;
      ctx.shadowColor = isHighlighted ? "#ffb83c" : "#ff4d24";
      ctx.shadowBlur = isHighlighted ? 14 : 9;
      ellipse(
        ctx,
        x,
        y,
        (isHighlighted ? 29 : 25) + pulse * 3,
        (isHighlighted ? 25 : 22) + pulse * 2.5,
        null,
        ringColor,
      );
      if (isHighlighted) {
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#ffe69e";
        const rOut = 36,
          rIn = 27;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          line(
            ctx,
            [
              [x + dx * rIn, y + dy * rIn],
              [x + dx * rOut, y + dy * rOut],
            ],
            "#ffe69e",
            1.8,
          );
        }
      }
      ctx.restore();
    }
    if (!j.settled) {
      ctx.save();
      ctx.setLineDash([3, 5]);
      ctx.lineDashOffset = -sceneTime * 8;
      ellipse(
        ctx,
        x,
        y,
        24,
        22,
        null,
        selected
          ? "#e8dc9c"
          : `rgba(178,212,137,${0.38 + 0.18 * Math.sin(sceneTime * 2 + j.id)})`,
      );
      ctx.restore();
    } else if (state.phase === "repair" && selected && j.damage < 2) {
      ctx.save();
      ellipse(ctx, x, y, 25, 22, null, "#f6b661cc");
      ctx.restore();
    }
    if (isSmall && selected) {
      ctx.save();
      ctx.strokeStyle = "#f2e59f99";
      ctx.lineWidth = 1;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          line(
            ctx,
            [
              [x + sx * 21, y + sy * 12],
              [x + sx * 21, y + sy * 18],
              [x + sx * 15, y + sy * 18],
            ],
            "#f2e59fcc",
            1.4,
          );
        }
      }
      ctx.restore();
    }
    if (tin > 0.015) {
      const r = 8 + Math.min(tin, 2.4) * 11,
        over = tin > 1.4,
        gray = j.quality === "冷焊",
        scorched = j.quality === "过热";
      const g = ctx.createRadialGradient(
        x - r * 0.28,
        y - r * 0.65,
        1,
        x,
        y,
        r * 1.5,
      );
      g.addColorStop(
        0,
        scorched
          ? "#827766"
          : gray
            ? "#a5aaa0"
            : `rgb(${Math.round(212 + liquid * 43)},${Math.round(221 + liquid * 34)},${Math.round(207 + liquid * 48)})`,
      );
      g.addColorStop(0.3, gray ? "#6c756d" : "#c1ccc1");
      g.addColorStop(0.48, scorched ? "#60533c" : gray ? "#7c857b" : "#536f68");
      g.addColorStop(0.77, gray ? "#858d80" : "#bdcfc6");
      g.addColorStop(1, "#34483d");
      ctx.beginPath();
      ctx.moveTo(x - r, y + 4);
      if (over) {
        ctx.bezierCurveTo(
          x - r - 3,
          y - r * 1.5,
          x + r + 4,
          y - r * 1.5,
          x + r,
          y + 4,
        );
      } else {
        ctx.bezierCurveTo(x - r * 0.45, y + 1, x - 4, y - 12, x - 3, y - 18);
        ctx.quadraticCurveTo(x, y - 22, x + 4, y - 18);
        ctx.bezierCurveTo(x + 6, y - 8, x + r * 0.45, y + 1, x + r, y + 4);
      }
      ctx.bezierCurveTo(x + r * 0.6, y + 15, x - r * 0.7, y + 15, x - r, y + 4);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = gray ? "#647566" : "#e0eadd99";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      if (!gray && !scorched) {
        ctx.beginPath();
        ctx.moveTo(x - r * 0.7, y + 6);
        ctx.quadraticCurveTo(x - 4, y + 7, x - 2, y - 13);
        ctx.strokeStyle = `rgba(245,255,236,${0.4 + liquid * 0.5})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (liquid > 0.1) {
        ctx.save();
        ctx.globalAlpha = liquid * 0.6;
        const shift = (sceneTime * 1.5) % 1;
        ctx.beginPath();
        ctx.ellipse(
          x,
          y + 4,
          r * (0.4 + shift * 0.6),
          4 + shift * 3,
          0,
          0.2,
          Math.PI * 0.9,
        );
        ctx.strokeStyle = "#ffffdb";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
      if (gray) {
        for (let n = 0; n < 22; n++) {
          ellipse(
            ctx,
            x + Math.sin(n * 4.7) * r * 0.75,
            y - 1 + Math.cos(n * 2.9) * 8,
            0.8,
            1,
            n % 2 ? "#bcc1af" : "#495b4d",
          );
        }
      }
    }
    if (isSmall) {
      // 贴片端帽 / IC 鸥翼引脚接触脚
      const foot = ctx.createLinearGradient(x - 7, y - 8, x + 7, y + 8);
      foot.addColorStop(0, "#8f9e95");
      foot.addColorStop(0.45, "#f0f4de");
      foot.addColorStop(1, "#6e7d75");
      if (j.type === "smd") {
        rr(ctx, x - 8, y - 9, 16, 18, 2, foot, "#d6dec8");
        rr(ctx, x - 5, y - 6, 10, 12, 1, "#dce5d555");
      } else {
        rr(ctx, x - 5, y - 11, 10, 22, 2, foot, "#cad4c0");
        line(ctx, [[x - 3, y - 8], [x + 3, y - 8]], "#ffffff88", 1.2);
      }
    } else {
      const pin = ctx.createLinearGradient(x - 3, 0, x + 4, 0);
      pin.addColorStop(0, "#627969");
      pin.addColorStop(0.5, "#edf0d1");
      pin.addColorStop(1, "#82997c");
      rr(ctx, x - 2.5, y - 18, 5, 20, 2, pin);
      ellipse(ctx, x, y - 18, 2.5, 2, "#f2f0c5");
    }
    if (j.settled) {
      const unrepairable = j.damage >= 2;
      const badgeColor = unrepairable ? "#f46348" : colors[j.quality];
      ellipse(ctx, x + 23, y - 22, 9, 9, "#14231b", badgeColor);
      text(
        ctx,
        unrepairable
          ? "×"
          : j.quality === "完美" || j.quality === "良好"
            ? "✓"
            : "!",
        x + 23,
        y - 18,
        11,
        badgeColor,
        "center",
      );
    }
    text(
      ctx,
      String(j.id + 1).padStart(2, "0"),
      x,
      y + 37,
      isSmall ? 13 : 9,
      isHighlighted ? "#ffe39a" : selected ? "#e6e9be" : "#a3bc9299",
      "center",
    );
    ctx.restore();
  }

  // 铜色扁平吸锡编织带：交叉斜纹纹理，吸锡加热时尖端泛银锡光泽。
  function drawWickBraid(p, active, heating, sceneTime) {
    const s = clamp(scale, 0.58, 1);
    const absorbed =
      active && heating && active.temp >= 230
        ? clamp(0.4 + 0.35 * Math.sin(sceneTime * 10), 0.25, 0.85)
        : 0;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(s, s);
    ctx.rotate(0.48);
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 8;
    const copper = ctx.createLinearGradient(-150, -10, 12, 10);
    copper.addColorStop(0, "#754120");
    copper.addColorStop(0.35, "#d88a4a");
    copper.addColorStop(0.65, "#b66932");
    copper.addColorStop(0.88, "#dc985a");
    copper.addColorStop(1, absorbed > 0 ? "#c8d4cf" : "#8b4f26");
    ctx.beginPath();
    ctx.moveTo(-165, -9);
    ctx.quadraticCurveTo(-80, -14, 14, -7);
    ctx.lineTo(14, 7);
    ctx.quadraticCurveTo(-80, 14, -165, 9);
    ctx.closePath();
    ctx.fillStyle = copper;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.clip();
    // 交叉编织纹理
    ctx.strokeStyle = "#5c2e1188";
    ctx.lineWidth = 1.4;
    for (let x = -170; x < 24; x += 7) {
      line(ctx, [[x, -16], [x + 16, 16]], "#5c2e1190", 1.3);
      line(ctx, [[x + 16, -16], [x, 16]], "#f3c38775", 1);
    }
    if (absorbed > 0) {
      const tipTin = ctx.createRadialGradient(8, 0, 1, 2, 0, 32);
      tipTin.addColorStop(0, `rgba(232,240,235,${absorbed})`);
      tipTin.addColorStop(1, "rgba(180,196,190,0)");
      ellipse(ctx, 2, 0, 32, 18, tipTin);
    }
    ctx.restore();
  }

  // 助焊剂涂抹笔：琥珀半透明松香笔管与针尖液滴。
  function drawFluxPen(p, sceneTime) {
    const s = clamp(scale, 0.58, 1);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-0.72);
    ctx.scale(s, s);
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 10;
    const body = ctx.createLinearGradient(0, -16, 0, 16);
    body.addColorStop(0, "#5c4a1e");
    body.addColorStop(0.35, "#d6b65a");
    body.addColorStop(0.65, "#9c7a2e");
    body.addColorStop(1, "#3b2f14");
    rr(ctx, 42, -15, 165, 30, 8, body, "#e3ca79");
    rr(ctx, 18, -9, 28, 18, 4, "#242c24", "#6e7a64");
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(19, -5);
    ctx.lineTo(19, 5);
    ctx.closePath();
    ctx.fillStyle = "#e8cf72";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    text(ctx, "松香助焊剂", 125, 4, 10, "#241b0b", "center");
    const drop = 4.2 + Math.sin(sceneTime * 4) * 0.6;
    ellipse(ctx, 1, 0, drop, drop * 0.78, "rgba(248,230,130,0.85)", "#fff3b8");
    ctx.restore();
  }

  // 烙铁尖端跟随指针，支持吸锡带与助焊剂笔外观。
  function drawIron() {
    const { mouse, active, sceneTime } = state;
    const { left, right, space, touchHeat, touchFeed } = state.input;
    const interactive = state.phase === "play" || state.phase === "repair";
    const finished = !interactive || state.placing;
    if (!mouse.visible || finished) return;
    const p = mouse;
    if (state.tool === "flux") {
      drawFluxPen(p, sceneTime);
      return;
    }
    const heating = Boolean(left || touchHeat);
    if (state.tool === "wick") {
      drawWickBraid(p, active, heating, sceneTime);
    }
    const hot = active ? clamp((active.temp - 100) / 320, 0, 1) : 0.1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-0.75);
    const s = clamp(scale, 0.58, 1);
    ctx.scale(s, s);
    ctx.shadowColor = "#0009";
    ctx.shadowOffsetY = 16;
    ctx.shadowOffsetX = 10;
    ctx.shadowBlur = 14;
    const metal = ctx.createLinearGradient(0, -18, 0, 18);
    metal.addColorStop(0, "#2e332d");
    metal.addColorStop(0.25, "#a3aa8a");
    metal.addColorStop(0.4, "#d2c9a1");
    metal.addColorStop(0.55, "#817b5d");
    metal.addColorStop(1, "#292f27");
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(82, -13);
    ctx.lineTo(177, -16);
    ctx.lineTo(177, 17);
    ctx.lineTo(82, 14);
    ctx.closePath();
    ctx.fillStyle = metal;
    ctx.fill();
    rr(ctx, 152, -24, 40, 49, 5, "#9a8b5c", "#b8ad7e");
    rr(ctx, 187, -30, 170, 60, 13, "#1b211e", "#465043");
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
    const grip = ctx.createLinearGradient(0, -28, 0, 28);
    grip.addColorStop(0, "#374139");
    grip.addColorStop(0.3, "#272f29");
    grip.addColorStop(1, "#0b120f");
    rr(ctx, 197, -29, 154, 58, 12, grip);
    for (let i = 0; i < 12; i++)
      line(
        ctx,
        [
          [203 + i * 8, -23],
          [203 + i * 8, 23],
        ],
        "#5b655336",
        2,
      );
    text(ctx, `恒温 · ${state.ironTemp ?? 415}°C`, 290, 4, 9, "#98a38c", "center");
    const glow = ctx.createRadialGradient(2, 0, 0, 2, 0, 25);
    glow.addColorStop(0, `rgba(255,213,121,${hot})`);
    glow.addColorStop(0.3, `rgba(255,133,41,${hot * 0.45})`);
    glow.addColorStop(1, "#ffb63c00");
    ellipse(ctx, 2, 0, 25, 25, glow);
    ctx.restore();
    if (state.tool === "iron" && (right || space || touchFeed)) {
      ctx.save();
      ctx.shadowBlur = 4;
      ctx.shadowColor = "#000";
      const blocked = active && active.temp < 250;
      const wobble = blocked ? Math.sin(sceneTime * 40) * 2 : 0;
      ctx.beginPath();
      ctx.moveTo(p.x - 140, p.y + 100);
      ctx.quadraticCurveTo(p.x - 60, p.y + 60, p.x - 6 + wobble, p.y + 3);
      ctx.strokeStyle = "#b8c4b5";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#eef0d3";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      if (blocked) {
        text(
          ctx,
          "温度不足 · 锡丝未熔化",
          p.x - 15,
          p.y + 45,
          11,
          "#e6bd7c",
          "center",
        );
      }
      ctx.restore();
    }
  }

  // 每种元件独立外形，所有实际引脚都来自关卡布局。
  function drawPart(part) {
    const { x, y, type } = part;
    if (type === "resistor") {
      drawResistor(x, y);
      return;
    }
    const pins = state.joints.filter((j) => j.part === part.key);
    const failed = pins.some(
      (j) => j.bridge || ["过热", "冷焊"].includes(j.quality),
    );
    const powered = state.phase === "power" && state.powerTime > 1 && !failed;
    ctx.save();
    ctx.translate(x, y);
    for (const pin of pins)
      line(
        ctx,
        [
          [pin.x - x, pin.y - y],
          [Math.max(-35, Math.min(35, pin.x - x)), -18],
        ],
        "#bdc5ac",
        4,
      );
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 8;
    if (type === "led") {
      const brightness = pins.every((j) => j.quality === "完美") ? 1 : 0.65;
      if (powered) {
        ctx.shadowColor = "#ff4b22";
        ctx.shadowBlur = 38 * brightness;
      }
      const g = ctx.createRadialGradient(-10, -47, 2, 0, -30, 35);
      g.addColorStop(0, powered ? "#fff2bd" : "#ffc19e");
      g.addColorStop(0.2, powered ? "#ff824c" : "#c64c33");
      g.addColorStop(1, "#501611");
      rr(ctx, -28, -62, 56, 49, 22, g, "#b96541");
      ellipse(ctx, 0, -15, 31, 12, "#7e2114", "#b96541");
      ellipse(ctx, -12, -43, 4, 10, "#ffe4c47f");
    } else if (type === "capacitor") {
      const g = ctx.createLinearGradient(-30, 0, 30, 0);
      g.addColorStop(0, "#17262b");
      g.addColorStop(0.35, "#597070");
      g.addColorStop(0.65, "#223c3e");
      g.addColorStop(1, "#0b171c");
      rr(ctx, -29, -65, 58, 64, 6, g, "#84948c");
      ellipse(ctx, 0, -64, 29, 10, "#aeb7ac", "#e0e1c8");
      line(
        ctx,
        [
          [-16, -69],
          [15, -59],
        ],
        "#52615b",
        1.5,
      );
      line(
        ctx,
        [
          [16, -69],
          [-15, -59],
        ],
        "#52615b",
        1.5,
      );
      text(ctx, "10 μF", 0, -26, 10, "#d3dfc8", "center");
    } else if (type === "transistor") {
      rr(ctx, -37, -60, 74, 42, 8, "#172321", "#6e7f6c");
      ellipse(ctx, 0, -60, 37, 13, "#34433b", "#859480");
      text(ctx, "驱动", 0, -37, 11, "#91a38a", "center");
    } else if (type === "smd") {
      // 陶瓷本体与镀锡双端帽细节
      const capL = ctx.createLinearGradient(-30, -13, -18, 13);
      capL.addColorStop(0, "#d7e0d4");
      capL.addColorStop(0.5, "#9eaeb0");
      capL.addColorStop(1, "#6c7a74");
      rr(ctx, -30, -14, 12, 28, 2.5, capL, "#dde5d5");
      rr(ctx, 18, -14, 12, 28, 2.5, capL, "#dde5d5");
      rr(ctx, -19, -13, 38, 26, 2, "#121a18", "#5f705b");
      rr(ctx, -17, -11, 34, 8, 1, "#2a352f88");
      text(ctx, "221", 0, 4, 10, "#d6dec8", "center");
    } else if (type === "ic") {
      // IC 封装倒角、一脚凹点及鸥翼引脚连接
      for (const pin of pins) {
        const px = pin.x - x;
        const dir = pin.y < y ? -1 : 1;
        rr(ctx, px - 4, dir < 0 ? -48 : 27, 8, 21, 1.5, "#b9c5b4", "#6e7d6c");
        line(ctx, [[px, dir < 0 ? -45 : 30], [px, dir < 0 ? -30 : 45]], "#eff2df", 2);
      }
      rr(ctx, -96, -30, 192, 60, 6, "#101a18", "#657a6b");
      rr(ctx, -90, -25, 180, 50, 4, "#1e2c26", "#394d42");
      ellipse(ctx, -78, -14, 4.5, 4.5, "#0d1612", "#8e9d84");
      ellipse(ctx, -78, -14, 2, 2, "#c8cfae");
      text(ctx, "精密控制 / 八引脚", 0, 4, 13, "#b2c1a9", "center");
    }
    ctx.restore();
  }

  // 放置预览在板坐标中绘制，与触屏坐标使用同一套变换。
  function drawPlacement() {
    if (!state.placing || !state.mouse.visible) return;
    const p = localPoint(state.mouse.x, state.mouse.y);
    const spec = TYPES[state.placing];
    ctx.save();
    ctx.setLineDash([6, 5]);
    rr(
      ctx,
      p.x - spec.width / 2,
      p.y - spec.height / 2,
      spec.width,
      spec.height,
      8,
      "#bddd8115",
      "#d3eaa5",
    );
    text(ctx, "点击放置 · " + spec.name, p.x, p.y, 12, "#e0eabc", "center");
    ctx.restore();
  }
  // 每帧合成缓存板、元件、粒子和操作工具。
  function render() {
    const { joints, shake, sceneTime, particles, popups } = state;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#101813";
    ctx.fillRect(0, 0, width, height);
    const lamp = ctx.createRadialGradient(
      width * 0.2,
      90,
      0,
      width * 0.25,
      150,
      width * 0.9,
    );
    lamp.addColorStop(0, "#be954322");
    lamp.addColorStop(0.45, "#7a753b0b");
    lamp.addColorStop(1, "#00000018");
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#a9bd8d08";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let x = 0; x < width; x += 27) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y < height; y += 27) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    // 工作台标识与暖色台灯。
    text(ctx, "工作区域 / 保持清洁", width - 23, 95, 8, "#69765d66", "right");
    ctx.save();
    ctx.translate(width / 2, centerY);
    if (shake > 0)
      ctx.translate(
        Math.sin(sceneTime * 85) * shake,
        Math.cos(sceneTime * 95) * shake,
      );
    ctx.rotate(-0.105);
    ctx.scale(scale, scale);
    ctx.save();
    ctx.shadowColor = "#000b";
    ctx.shadowBlur = 38;
    ctx.shadowOffsetY = 24;
    rr(ctx, -348, -210, 696, 419, 16, "#0e1d12");
    ctx.restore();
    ctx.drawImage(boardCache, -400, -265, 800, 530);
    // 连锡以相邻焊盘间的金属桥表现。
    joints
      .filter((j) => j.bridge)
      .forEach((j) => {
        const n = nearestJoint(j, joints);
        const g = ctx.createLinearGradient(j.x, j.y - 5, j.x, j.y + 6);
        g.addColorStop(0, "#a8b9aa");
        g.addColorStop(0.4, "#e0e8d5");
        g.addColorStop(1, "#4e6c5a");
        line(
          ctx,
          [
            [j.x, j.y],
            [n.x, n.y],
          ],
          g,
          10,
        );
      });
    state.parts.forEach(drawPart);
    const faultIds = getFaultIds();
    joints.forEach((j) => drawJoint(j, faultIds));
    drawPlacement();
    ctx.restore();
    for (const p of particles) {
      const pos = boardPoint(p.x, p.y);
      ctx.globalAlpha = (p.life / p.max) * 0.28;
      const r = p.size * (1 + (1 - p.life / p.max) * 2) * scale;
      const g = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, r);
      g.addColorStop(0, p.dark ? "#a58d63" : "#d6dcc5");
      g.addColorStop(1, "#b8c2a000");
      ellipse(ctx, pos.x, pos.y, r, r, g);
    }
    ctx.globalAlpha = 1;
    drawIron();
    for (const p of popups) {
      const pos = boardPoint(p.x, p.y);
      ctx.globalAlpha = Math.min(1, p.life);
      text(
        ctx,
        p.text,
        pos.x,
        pos.y - (2.8 - p.life) * 15,
        15,
        p.color,
        "center",
      );
    }
    ctx.globalAlpha = 1;
  }

  return {
    render,
    resize,
    buildBoard,
    boardPoint,
    localPoint,
    get scale() {
      return scale;
    },
    get dpr() {
      return dpr;
    },
  };
}
