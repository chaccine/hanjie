# 焊接大师 · 模块契约（返修 / 助焊剂 / 温控 / 排障升级）

本文件是本次升级的唯一接口契约。Codex 与 Antigravity 并行开发时都必须严格遵守；
契约如需调整，由主控修改本文件后再通知双方，任何一方不得自行更改字段名或函数签名。

## 1. 目录隔离（硬性）

| 负责方 | 允许修改 | 禁止修改 |
|---|---|---|
| Codex（核心逻辑与测试） | `js/physics.js`、`js/levels.js`、`js/scoring.js`、`js/storage.js`、`js/particles.js`、新增 `js/repair.js`、`tests/**` | `index.html`、`style.css`、`css/**`、`js/render.js`、`js/ui.js`、`js/hud.js`、`js/input.js`、`js/audio.js`、`js/main.js`、`README.md` |
| Antigravity（界面与交互） | `index.html`、`css/**`、`style.css`（薄壳入口）、`js/render.js`、`js/ui.js`、`js/hud.js`、`js/input.js`、`js/audio.js`、`js/main.js` | `js/physics.js`、`js/levels.js`、`js/scoring.js`、`js/storage.js`、`js/particles.js`、`js/repair.js`、`tests/**`、`README.md` |
| CodeBuddy（收口） | 界面文案、`README.md` | 逻辑与样式结构 |

双方都不执行 `git commit` / `git push`，由主控统一提交。不得在任何文件中写入本机绝对路径（例如开发机上的绝对路径）、密码、token 或邮箱。

## 2. 硬性回归底线

- `node tests/physics.test.mjs` 原有断言必须 100% 原样通过，不得删改或削弱。
- 默认烙铁温度 `415`°C 时，热学、送锡、润湿、桥连、结算行为与原版完全一致：
  完美轨迹峰值 `370.2920467543061`，锡量 `0.8215`。
- 未使用新工具（无助焊剂、无吸锡、无返修）时，`inspectBoard` 原有字段值不变。
- `hanjie_progress_v2`、`hanjie_audio_v2` 存档格式不变。

## 3. 状态字段

```js
state.tool: "iron" | "wick" | "flux"          // 默认 "iron"
state.ironTemp: 320 | 350 | 380 | 415          // 默认 415
state.repair: { active: false, attempts: 0, usedWick: false, usedFlux: false }
state.phase: "select" | "play" | "power" | "repair" | "result"
state.powerRuns: number                         // 本关已进行的通电次数，首次为 1
```

每个 `joint`（由 `makeJoints` 初始化）新增：

```js
flux: 0        // 0..1 助焊剂覆盖程度
oxidized: 0    // 0..1 氧化程度
reworked: 0    // 该焊点被返修的次数
wickTime: 0    // 吸锡带累计作用秒数
```

`makeJoints` 可以为每个焊点补充 `id` 以外的上述默认字段；不得改变原有字段初始值。

## 4. `js/repair.js` 导出（纯逻辑，不访问 DOM）

| 函数 | 行为 |
|---|---|
| `IRON_TEMPS` | 常量数组 `[320, 350, 380, 415]` |
| `setIronTemp(state, temp)` | `temp` 转为数字后属于 `IRON_TEMPS` 才写入 `state.ironTemp` 并返回 `true`，否则不改并返回 `false`。任意阶段可调用，但只影响之后的加热。 |
| `setTool(state, tool)` | `tool` 属于 `"iron" | "wick" | "flux"` 时写入并返回 `true`，否则返回 `false`。仅在 `play` / `repair` 阶段有意义。 |
| `applyFlux(state, jointId)` | 对指定焊点涂助焊剂：`flux = min(1, flux + 0.6)`，`oxidized` 降低（乘 0.3），`repair.usedFlux = true`。焊点不存在返回 `false`，成功返回 `true`。可对已结算焊点使用（返修前处理）。 |
| `stepWick(state, dt)` | 仅当 `state.tool === "wick"` 且当前 `active` 焊点正被加热（左键 / 触屏加热）时生效：焊点温度按烙铁温度升温（与烙铁同一热模型），温度 ≥ 230°C 后以每秒约 0.9 的速度吸走锡；`wickTime += dt`；`repair.usedWick = true`。吸锡后若 `tin <= 1.4`，重新评估并在条件不再满足时清除 `bridge`（与相邻焊点的桥连一起解除）。吸锡带作用中的焊点在移开并冷却到 180°C 以下后按 `qualityOf` 重新结算。 |
| `canRework(joint)` | 已结算（`settled`）且不是不可修复的彻底烧损（`damage >= 2`）时返回 `true`。彻底烧损的焊盘不可返修，只能重开本关。 |
| `beginRework(state, jointId)` | 仅在 `phase === "repair"` 且 `canRework` 时生效：把焊点恢复为可再次焊接（`settled = false`，`quality = null`，`peak`、`heat`、`damage`、`overTime`、`thermalSum`、`thermalMass`、`wet` 重置，保留当前 `tin`，除非随后用吸锡带吸走），`reworked += 1`，`repair.attempts += 1`。成功返回 `true`。 |
| `enterRepair(state)` | 仅当 `phase === "power"`、通电已结束（`powerTime >= 4.5`）、`result.success === false`、且不是限时耗尽失败时生效：`phase = "repair"`，`repair.active = true`，`tool = "iron"`。成功返回 `true`。 |
| `finishRepair(state)` | 仅当 `phase === "repair"` 时生效：若仍有未结算焊点返回 `false`；否则进入通电复测：`phase = "power"`，`repair.active = false`，`powerTime = 0`，`powerStage = 0`，`powerRuns += 1`，重新计算 `result = inspectBoard(state)`。 |

所有函数对非法输入必须安全返回 `false`，不得抛异常。

## 5. 物理扩展（`js/physics.js`）

- `stepPhysics(state, dt, onSettle)` 签名不变。
- 烙铁温度：加热目标温度 `25 + (ironTemp - 25) * contact`，`ironTemp` 取 `state.ironTemp ?? 415`。因此 415°C 与原版逐位一致；低温档升温更慢、峰值更低，更容易冷焊，也更不容易过热。
- 助焊剂：`flux > 0` 时提高润湿速度（最多约 +60%），并抑制氧化；`flux === 0` 时公式与原版一致。
- 氧化：长时间高温且无助焊剂时 `oxidized` 缓慢上升；`oxidized` 较高会降低润湿上限。默认流程下不得影响原有判定结果。
- `qualityOf(joint)` 对 `flux` / `oxidized` 缺省（`undefined`）按 0 处理。
- `phase === "repair"` 时物理照常步进；返修阶段不计关卡用时。

## 6. 评分（`js/scoring.js`）

`inspectBoard(state, timedOut = false)` 保留全部原有字段
（`success, reasons, warnings, quality, speed, combo, total, stars, timedOut`），新增：

```js
faults: [{ jointId, part, name, code, severity, hint }]
repairPenalty: number   // 返修扣分，0 起
```

- `code` 取值：`"incomplete"`（未完成）、`"bridge"`（连锡桥连）、`"overheat"`（过热烧损）、`"cold"`（冷焊）、`"excess"`（锡过多，警告）、`"timeout"`（限时耗尽，`jointId` 为 `null`）。
- `severity`：导致失败的为 `"error"`，仅警告为 `"warning"`。
- `part` 为焊点的 `part` 字段（如 `"resistor-1"`），`name` 为焊点名称，`hint` 为中文修复建议（例如“用吸锡带吸走多余焊锡，再补焊”）。
- `repairPenalty = min(15, 3 * repair.attempts)`，从 `total` 中扣除且不低于 0；`attempts = 0` 时不扣分。扣分后按原阈值重新计算 `stars`。
- 若 `state.repair` 不存在，按 `attempts = 0` 处理。

## 7. 存储（`js/storage.js`）

```js
loadSettings(): { ironTemp: 320|350|380|415, tool: "iron"|"wick"|"flux" }
saveSettings({ ironTemp, tool }): void
```

- 键名 `hanjie_settings_v1`。
- 损坏、缺失、非法值一律降级为 `{ ironTemp: 415, tool: "iron" }`；存储不可用时不抛异常。
- 不读写 `hanjie_progress_v2`。

## 8. 界面与 DOM 约定

| 元素 | 说明 |
|---|---|
| `#tool-iron` `#tool-wick` `#tool-flux` | 工具切换按钮，当前工具加 `aria-pressed="true"` 与 `.active` |
| `#temp-select` | `<select>`，选项值 `"320" "350" "380" "415"` |
| `#repair-entry` | 通电失败对话框中的“进入返修”按钮；仅通电结束且失败、非限时耗尽时显示 |
| `#repair-done` | 返修阶段的“完成返修，重新通电”按钮；仅 `phase === "repair"` 时显示 |
| `#fault-list` | 故障列表容器，按 `result.faults` 渲染；点击某条高亮对应焊点 |
| `#repair-panel` | 返修 / 排障面板容器 |

- 工具栏容器 `#tool-bar` 位于工作台内，桌面与手机均可见、不遮挡画布与触屏按钮。
- 画布上：故障焊点在通电失败与返修阶段用醒目描边高亮；助焊剂表现为焊点周围淡黄色薄膜；吸锡带表现为烙铁旁的铜色编织带。
- 骨架中以上元素已以 `hidden` 形式占位，Antigravity 可调整其位置、标签与样式，但不得改 id。

## 9. `window.__game` 调试接口

保留全部现有方法。新增：

```js
setTool(tool)        // 调用 repair.setTool，返回布尔
setIronTemp(temp)    // 调用 repair.setIronTemp，返回布尔
rework(id)           // 返修阶段调用 beginRework；不直接写品质
enterRepair()        // 调用 repair.enterRepair
finishRepair()       // 调用 repair.finishRepair，并像 beginPower 一样展示通电对话框
flux(id)             // 对指定焊点涂助焊剂（等同选助焊剂后点击该焊点）
```

`getState()` 额外返回 `tool`、`ironTemp`、`repair`、`powerRuns`。
`input({ joint, heat, feed })` 在 `phase === "repair"` 时同样生效；吸锡带通过 `setTool("wick")` 后用 `input` 加热来驱动，必须走真实物理步进。

## 10. 玩法闭环

1. 正常焊接 → 全部结算 → 通电测试。
2. 通电成功：照旧结算、记录星级。
3. 通电失败：对话框列出 `#fault-list`，板上高亮故障焊点，显示 `#repair-entry`。
4. 进入返修：可切换吸锡带吸走多余锡 / 解除连锡，涂助焊剂，`rework(id)` 重新加热补焊。
5. 完成返修 → 重新通电 → 通过则记录星级（含返修扣分）。
6. 刷新后 `hanjie_settings_v1` 保留温控与工具偏好，`hanjie_progress_v2` 不丢。

## 11. 测试约定

- 单元测试：`node --test tests/` 或逐个 `node tests/*.test.mjs`，全部 0 失败。
- E2E：`tests/e2e/hanjie.e2e.mjs`，地址从环境变量 `HANJIE_URL` 读取，默认 `http://127.0.0.1:18812`；截图输出到相对目录 `tests/e2e/screenshots/`（不提交）。只用相对路径。
