import { LEVELS, TYPES } from "./levels.js";
import { COLORS } from "./physics.js";
import { formatTime, updateHUD } from "./hud.js";
import { storageUnavailable } from "./storage.js";
const $ = (id) => document.getElementById(id);

const FAULT_LABELS = {
  incomplete: "未完成",
  bridge: "连锡",
  overheat: "过热",
  cold: "冷焊",
  excess: "锡过多",
  timeout: "超时",
};

// 一次绑定入口事件，换板仅替换内容，不叠加监听器。
export function createUI(state, actions, audio) {
  let faultListKey = "";
  $("level-grid").addEventListener("click", (event) => {
    const card = event.target.closest("[data-level]");
    if (card && !card.disabled) actions.start(Number(card.dataset.level));
  });
  $("sandbox-entry").onclick = actions.sandbox;
  $("menu").onclick = actions.menu;
  $("reset").onclick = actions.retry;
  $("restart").onclick = actions.retry;
  $("result-menu").onclick = actions.menu;
  $("next-level").onclick = () => actions.start(state.level.id + 1);
  $("view-result").onclick = () => {
    if (state.powerTime >= 4.5) actions.result();
  };
  for (const id of ["tool-iron", "tool-wick", "tool-flux"]) {
    const btn = $(id);
    if (btn) btn.onclick = () => actions.setTool(btn.dataset.tool);
  }
  $("temp-select").onchange = (event) => {
    actions.setIronTemp(Number(event.target.value));
  };
  $("repair-entry").onclick = () => actions.enterRepair();
  $("repair-done").onclick = () => actions.finishRepair();
  $("fault-list").addEventListener("click", (event) => {
    const item = event.target.closest("[data-joint-id]");
    if (!item) return;
    const raw = item.dataset.jointId;
    const id = raw === "" ? null : Number(raw);
    state.highlightedJoint = Number.isInteger(id) ? id : null;
    if (state.highlightedJoint !== null) {
      const joint = state.joints.find((j) => j.id === state.highlightedJoint);
      if (joint) state.lastJoint = joint;
    }
    for (const btn of $("fault-list").querySelectorAll(".fault-btn")) {
      const active =
        btn.dataset.jointId !== "" &&
        Number(btn.dataset.jointId) === state.highlightedJoint;
      btn.classList.toggle("selected", active);
      if (active) btn.setAttribute("aria-current", "true");
      else btn.removeAttribute("aria-current");
    }
    actions.render?.();
  });
  for (const id of ["summary", "power-dialog"])
    $(id).addEventListener("cancel", (event) => event.preventDefault());
  $("part-type").replaceChildren(
    ...Object.entries(TYPES).map(([key, spec]) => {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = spec.name;
      return option;
    }),
  );
  $("place-part").onclick = () => {
    actions.release();
    state.placing = $("part-type").value;
    $("sandbox-message").textContent =
      "点击板上空白处放置；可再次点击“放置元件”继续添加。";
  };
  $("cancel-place").onclick = () => {
    state.placing = null;
    $("sandbox-message").textContent = "已回到焊接模式。";
  };
  $("clear-sandbox").onclick = actions.clear;
  $("sound").onclick = () => {
    audio.init();
    audio.settings.effects = !audio.settings.effects;
    audio.apply();
    syncAudio();
  };
  $("music").onclick = () => {
    audio.init();
    audio.settings.music = !audio.settings.music;
    audio.apply();
    syncAudio();
  };
  $("volume").oninput = (event) => {
    audio.init();
    audio.settings.volume = Number(event.target.value) / 100;
    audio.apply();
  };

  function syncAudio() {
    $("sound").textContent = audio.settings.effects ? "♫" : "♪";
    $("sound").setAttribute(
      "aria-label",
      audio.settings.effects ? "关闭音效" : "开启音效",
    );
    $("sound").setAttribute("aria-pressed", String(audio.settings.effects));
    $("music").textContent = `氛围音乐 ${audio.settings.music ? "开" : "关"}`;
    $("music").setAttribute("aria-pressed", String(audio.settings.music));
    $("volume").value = audio.settings.volume * 100;
  }

  // 存档只决定已通过关卡之后的解锁，不允许按钮跳过课程。
  function showSelection() {
    closeDialogs();
    $("selection").hidden = false;
    $("workshop").hidden = true;
    $("saved-progress").textContent =
      `${state.progress.reduce((n, p) => n + p.stars, 0)} / 27 星 · ${state.progress.filter((p) => p.stars).length} / 9 已通过`;
    $("level-grid").replaceChildren(
      ...LEVELS.map((level, index) => {
        const unlocked = index === 0 || state.progress[index - 1].stars > 0;
        const stars = state.progress[index].stars;
        const card = document.createElement("button");
        card.className = `level-card ${unlocked ? "unlocked" : "locked"} ${stars ? "completed" : ""}`;
        card.disabled = !unlocked;
        card.dataset.level = index;
        card.innerHTML = `<div class="card-top"><span class="level-number">${String(index + 1).padStart(2, "0")}</span><span class="card-category">${level.category}</span><span class="card-status">${stars ? "已完成" : unlocked ? "可挑战 ↗" : "待解锁"}</span></div><h4>${level.name}</h4><p>${level.target}</p><div class="card-bottom"><span>${level.count} 个焊点 ${level.limit ? "· 限时 75 秒" : ""}</span><span class="card-stars" aria-label="${stars} 星">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</span></div>${unlocked ? "" : '<span class="lock-note">完成上一关解锁</span>'}`;
        return card;
      }),
    );
  }

  function syncTools() {
    const tool = state.tool ?? "iron";
    for (const id of ["tool-iron", "tool-wick", "tool-flux"]) {
      const btn = $(id);
      if (!btn) continue;
      const active = btn.dataset.tool === tool;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    $("temp-select").value = String(state.ironTemp ?? 415);
    const inRepair = state.phase === "repair";
    $("repair-done").hidden = !inRepair;
    $("workshop").classList.toggle("repair-mode", inRepair);
  }

  function faultStatusOf(fault) {
    if (fault.jointId === null) return { text: "", cls: "" };
    const j = state.joints.find((item) => item.id === fault.jointId);
    if (!j) return { text: "", cls: "" };
    if (state.phase === "repair") {
      if (!j.settled) return { text: "返修中", cls: "" };
      if (j.damage >= 2) return { text: "不可返修", cls: "unrepairable" };
      const stillBad =
        j.bridge ||
        j.quality === "过热" ||
        j.quality === "冷焊" ||
        (fault.code === "excess" && j.quality === "锡过多");
      if (!stillBad) return { text: "已修复", cls: "resolved" };
      return {
        text: actions.canRework(j) ? "待返修" : "不可返修",
        cls: actions.canRework(j) ? "" : "unrepairable",
      };
    }
    if (j.damage >= 2) return { text: "不可返修", cls: "unrepairable" };
    return { text: "点击定位", cls: "" };
  }

  function syncRepair() {
    const panel = $("repair-panel");
    const r = state.result;
    const faults = r?.faults ?? [];
    const showInPower =
      state.phase === "power" &&
      state.powerTime >= 4.5 &&
      !r?.success &&
      faults.length > 0;
    const showInRepair = state.phase === "repair";
    if (!showInPower && !showInRepair) {
      panel.hidden = true;
      faultListKey = "";
      return;
    }
    const slot = showInPower
      ? $("power-repair-slot")
      : $("workshop-repair-slot");
    if (panel.parentElement !== slot) slot.appendChild(panel);
    panel.hidden = false;
    const statusEl = $("repair-status");
    statusEl.classList.remove("warn");
    if (showInRepair) {
      const pending = state.joints.filter((j) => !j.settled).length;
      const attempts = state.repair?.attempts ?? 0;
      statusEl.textContent = pending
        ? `仍有 ${pending} 个焊点待冷却结算`
        : `返修次数 ${attempts} · 点击故障点可高亮定位`;
    } else {
      statusEl.textContent = `共 ${faults.length} 项排障建议`;
    }
    const key = JSON.stringify([
      state.phase,
      state.highlightedJoint,
      faults.map((f) => [
        f.jointId,
        f.code,
        f.severity,
        f.name,
        f.hint,
        faultStatusOf(f).text,
      ]),
    ]);
    if (key === faultListKey) return;
    faultListKey = key;
    $("fault-list").replaceChildren(
      ...faults.map((fault) => {
        const li = document.createElement("li");
        li.className = "fault-item";
        const btn = document.createElement("button");
        btn.type = "button";
        const st = faultStatusOf(fault);
        const isSelected =
          fault.jointId !== null && fault.jointId === state.highlightedJoint;
        btn.className = `fault-btn severity-${fault.severity || "error"} ${st.cls} ${isSelected ? "selected" : ""}`;
        btn.dataset.jointId =
          fault.jointId === null ? "" : String(fault.jointId);
        if (isSelected) btn.setAttribute("aria-current", "true");
        const badge = document.createElement("span");
        badge.className = "fault-badge";
        badge.textContent = FAULT_LABELS[fault.code] || fault.code;
        const body = document.createElement("span");
        body.className = "fault-body";
        const title = document.createElement("span");
        title.className = "fault-title";
        title.textContent = fault.name;
        const hint = document.createElement("span");
        hint.className = "fault-hint";
        hint.textContent = fault.hint || "";
        body.append(title, hint);
        btn.append(badge, body);
        if (st.text) {
          const stSpan = document.createElement("span");
          stSpan.className = "fault-state";
          stSpan.textContent = st.text;
          btn.appendChild(stSpan);
        }
        li.appendChild(btn);
        return li;
      }),
    );
  }

  function notifyRepairIncomplete() {
    const statusEl = $("repair-status");
    statusEl.textContent = "仍有未结算焊点，请等待冷却结算后再通电";
    statusEl.classList.add("warn");
    $("hint-title").textContent = "还有焊点未冷却结算";
    $("hint-text").textContent = "松开加热与送锡，等待温度降到 180°C 以下";
  }

  function notifyUnrepairable() {
    const statusEl = $("repair-status");
    statusEl.textContent = "该焊盘已彻底烧损（不可返修），请重新开始本关";
    statusEl.classList.add("warn");
  }

  function closeDialogs() {
    for (const id of ["summary", "power-dialog"]) if ($(id).open) $(id).close();
  }

  function tray() {
    $("component-tray").replaceChildren(
      ...state.parts.map((part) => {
        const div = document.createElement("div");
        div.className = "component-card";
        const art =
          part.type === "resistor"
            ? "resistor"
            : part.type === "led"
              ? "led"
              : `part-${part.type}`;
        div.innerHTML = `<div class="component-art ${art}"><i></i></div><div><strong>${TYPES[part.type].name}</strong><span>${part.name} · ${part.value}</span></div><b id="part-${part.key}">0/0</b>`;
        return div;
      }),
    );
    updateHUD(state);
  }

  function showWorkshop() {
    closeDialogs();
    $("selection").hidden = true;
    $("workshop").hidden = false;
    const sandbox = state.mode === "sandbox";
    $("sandbox-tools").hidden = !sandbox;
    document.querySelector(".level .eyebrow").textContent = sandbox
      ? "自由实验 / 无限制"
      : `课程进度 / ${String(state.level.id + 1).padStart(2, "0")}`;
    document.querySelector(".level strong").textContent = sandbox
      ? "自由沙盒"
      : state.level.name;
    $("mission").textContent = sandbox
      ? "自由放置六类元件，专注练习每一个焊点。无计时，无评分。"
      : state.level.target;
    document.querySelector(".board-caption").textContent = sandbox
      ? "自由实验板 · 选择元件，点击放置"
      : `${state.level.name} · ${state.joints.length} 个连接`;
    document.querySelector(".stage-label .muted:last-child").textContent =
      sandbox ? "自由实验板" : `练习板 ${state.level.id + 1}`;
    document.querySelector(".station-note p").textContent = sandbox
      ? "自由沙盒 / 不计时不评分"
      : state.level.limit
        ? "限时急修 / 首次加热开始计时"
        : "练习模式 / 不限时";
    $("timer").classList.remove("urgent");
    $("reset").title = sandbox ? "清除焊锡，保留布局" : "重新开始本关";
    tray();
  }

  // 依次演示指示灯、蜂鸣器与电机，故障保持可读直到查看结算。
  function power() {
    const t = state.powerTime;
    const r = state.result;
    const complete = t >= 4.5;
    const cold = state.joints.some((j) => j.quality === "冷焊");
    const severe = state.joints.some(
      (j) => j.bridge || j.quality === "过热" || !j.settled,
    );
    const dim = state.joints.some((j) => j.quality !== "完美");
    $("power-title").textContent = complete
      ? r.success
        ? "通电成功，每个连接都在回应。"
        : "通电失败，先找到问题所在。"
      : [
          "检查线路与电源保护…",
          "指示灯自检…",
          "蜂鸣器自检…",
          "电机驱动自检…",
          "正在记录测试结果…",
        ][Math.min(4, Math.floor(t))];
    $("power-dialog").classList.toggle("failed", complete && !r.success);
    $("power-caption").textContent = complete
      ? r.success
        ? "指示灯亮起 · 蜂鸣器响应 · 电机正常转动"
        : "已切断异常供电，请对照排障清单检查连接。"
      : "低压供电已接入 · 请稍候";
    $("power-progress").style.width = `${Math.min(100, (t / 4.5) * 100)}%`;
    ["led", "buzzer", "motor"].forEach((name, i) => {
      const el = $("test-" + name);
      const on = t >= i + 1;
      el.className = `test-device ${on ? (r.success ? "powered" : "fault") : ""} ${on && cold && !severe && i === 0 ? "flicker" : ""} ${dim ? "dim" : ""} ${on && severe ? "smoking" : ""}`;
      el.querySelector("span").textContent = !on
        ? "等待供电"
        : r.success
          ? ["稳定发光", "自检鸣响", "运转正常"][i]
          : [
              cold && !severe ? "接触不良 · 闪烁" : "未亮起",
              "电路异常",
              "停止转动",
            ][i];
    });
    $("power-reasons").replaceChildren(
      ...(complete ? [...r.reasons, ...r.warnings] : []).map((reason) => {
        const p = document.createElement("p");
        p.textContent = reason;
        return p;
      }),
    );
    $("view-result").disabled = !complete;
    $("view-result").textContent = complete ? "查看结算 →" : "测试进行中…";
    $("repair-entry").hidden = !(complete && !r.success && !r.timedOut);
    syncRepair();
  }

  function showPower() {
    power();
    if (!$("power-dialog").open) $("power-dialog").showModal();
  }

  function showResult() {
    closeDialogs();
    syncRepair();
    const r = state.result;
    $("result-stars").textContent =
      "★".repeat(r.stars) + "☆".repeat(3 - r.stars);
    $("result-title").textContent = r.success
      ? state.level.id === 8
        ? "急修完成，你已走完全部课程。"
        : "电路已就绪，继续下一次连接。"
      : "找到问题，再焊一次。";
    $("summary-copy").textContent =
      `${state.level.name} · 最高连续完美 ${state.maxCombo} 次。${r.success ? "本关已通过，最佳成绩已保存。" : "通电未通过，本次为 0 星，重试通过后可解锁下一关。"}${storageUnavailable() ? "浏览器无法保存进度，本次进度仅在当前页面有效。" : ""}`;
    $("final-score").textContent = r.total;
    $("final-perfect").textContent =
      `${state.joints.filter((j) => j.quality === "完美").length} / ${state.joints.length}`;
    $("final-time").textContent = formatTime(state.elapsed);
    const penaltyText =
      r.repairPenalty > 0 ? `　－　返修扣分 ${r.repairPenalty}` : "";
    $("score-breakdown").textContent =
      `焊点质量 ${r.quality}/70　＋　速度 ${r.speed}/20　＋　连击 ${r.combo}/10${penaltyText}${r.success ? "" : "　· 通电失败：0 星"}`;
    $("result-list").replaceChildren(
      ...state.joints.map((j) => {
        const div = document.createElement("div");
        const name = document.createElement("span");
        const quality = document.createElement("span");
        name.textContent = j.name;
        quality.textContent = j.bridge ? "连锡短路" : j.quality || "未完成";
        quality.style.color = COLORS[j.quality] || "#f48663";
        div.append(name, quality);
        return div;
      }),
    );
    $("next-level").hidden = !r.success || state.level.id >= LEVELS.length - 1;
    $("summary").showModal();
  }

  syncAudio();
  syncTools();
  return {
    showSelection,
    showWorkshop,
    showPower,
    power,
    showResult,
    tray,
    closeDialogs,
    syncTools,
    syncRepair,
    notifyRepairIncomplete,
    notifyUnrepairable,
  };
}
