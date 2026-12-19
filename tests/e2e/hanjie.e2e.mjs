// node tests/e2e/hanjie.e2e.mjs
// 使用项目内或 NODE_PATH 中的 playwright。可用 HANJIE_BROWSER_CHANNEL=chrome 选择系统浏览器。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const url = process.env.HANJIE_URL || "http://127.0.0.1:18812";
const devices = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, hasTouch: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, hasTouch: true },
];
let passed = 0, failed = 0;

function fail(label, error) {
  failed++;
  console.error(`✗ ${label} — ${error.message}`);
}

async function snapshot(page, name) {
  const path = fileURLToPath(new URL(`./screenshots/${name}.png`, import.meta.url));
  await page.screenshot({ path, fullPage: true });
}

async function fit(page) {
  const [width, viewport] = await page.evaluate(() => [
    document.documentElement.scrollWidth, window.innerWidth,
  ]);
  assert.ok(width <= viewport, `横向溢出，页面 ${width}px，视口 ${viewport}px`);
}

async function state(page) {
  return page.evaluate(() => window.__game.getState());
}

async function progress(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("hanjie_progress_v2")));
}

async function start(page, level) {
  await page.evaluate((level) => {
    const game = window.__game;
    if (!game.start(level)) throw new Error(`第 ${level + 1} 关未解锁`);
    game.advance(0);
  }, level);
}

// 整条输入序列在同一浏览器任务内执行，避免受到真实帧耗时影响。
async function solder(page, joint, kind = "perfect") {
  return page.evaluate(({ joint, kind }) => {
    const g = window.__game;
    g.input({ joint, heat: true });
    g.advance(kind === "cold" ? 1.7 : 2.3);
    if (kind === "bridge") {
      // 交替接触以免过热，持续送锡到足以搭桥。
      for (let i = 0; i < 90; i++) {
        const heat = g.getState().joints[joint].temp < 340;
        g.input({ joint, heat, feed: true });
        g.advance(0.05);
      }
    } else {
      g.input({ joint, heat: true, feed: true });
      g.advance(kind === "cold" ? 0.25 : 1.55);
    }
    g.input({});
    g.advance(kind === "bridge" ? 3 : 2);
    return g.getState().joints[joint];
  }, { joint, kind });
}

async function power(page) {
  const s = await page.evaluate(() => {
    window.__game.advance(5);
    return window.__game.getState();
  });
  assert.equal(s.phase, "power", "未进入通电阶段");
  assert.ok(s.powerTime >= 4.5, "通电尚未结束");
  await fit(page);
  return s;
}

async function selectTool(page, tool) {
  const button = page.locator(`#tool-${tool}`);
  await button.click();
  assert.equal((await state(page)).tool, tool, `未切换到 ${tool}`);
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  assert.ok(await button.evaluate((el) => el.classList.contains("active")));
}

async function repair(page, device, code) {
  await start(page, code === "bridge" ? 1 : 0);
  const bad = await solder(page, 0, code);
  if (code === "bridge") assert.ok(bad.bridge, "LED 未出现桥连");
  else assert.equal(bad.quality, "冷焊");
  await solder(page, 1);
  const first = await power(page);
  assert.equal(first.result.success, false, "故障板意外通过通电");
  assert.ok(first.result.faults.some((f) => f.code === code && f.jointId === 0),
    `故障列表未定位到焊点 0 的 ${code}`);
  await snapshot(page, `${device}-${code}-failure`);
  await page.locator("#repair-entry").click();
  const entered = await state(page);
  assert.equal(entered.phase, "repair", "点击进入返修后阶段不符");
  assert.ok(entered.repair.active);
  assert.equal(entered.tool, "iron");
  await fit(page);
  if (code === "bridge") {
    await selectTool(page, "wick");
    const after = await page.evaluate(() => {
      const g = window.__game;
      g.input({ joint: 0, heat: true });
      g.advance(3.8);
      g.input({});
      g.advance(3);
      return g.getState();
    });
    const j = after.joints[0];
    assert.ok(after.repair.usedWick && j.wickTime > 0, "吸锡带未实际加热");
    assert.ok(j.tin < bad.tin && j.tin <= 1.4, `吸锡后仍有 ${j.tin} 锡量`);
    assert.ok(after.joints.every((joint) => !joint.bridge), "桥连未解除");
    assert.ok(j.settled && j.temp < 180, "吸锡后冷却未结算");
    await snapshot(page, `${device}-wick`);
    await selectTool(page, "iron");
  }
  assert.ok(await page.evaluate(() => window.__game.rework(0)), "rework(0) 被拒绝");
  const fixed = await solder(page, 0);
  assert.ok(fixed.settled && ["完美", "良好"].includes(fixed.quality),
    `补焊结算异常，品质为 ${fixed.quality}`);
  assert.equal((await state(page)).elapsed, entered.elapsed, "返修期间关卡计时增加");
  await page.locator("#repair-done").click();
  const retest = await power(page);
  assert.equal(retest.powerRuns, 2);
  assert.equal(retest.repair.active, false);
  assert.equal(retest.result.repairPenalty, 3);
  assert.ok(retest.result.success && retest.result.stars > 0,
    `复测失败，${retest.result.reasons.join("，")}`);
  assert.ok((await progress(page))[retest.level].stars >= retest.result.stars);
}

async function runDevice(browser, { name, viewport, hasTouch }) {
  const context = await browser.newContext({ viewport, hasTouch, isMobile: hasTouch });
  const errors = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console error ${m.text()}`);
    });

    async function scenario(id, title, run) {
      const label = `${name} / ${title}`;
      try {
        await run();
        await snapshot(page, `${name}-${id}`);
        if (errors.length) throw new Error(errors.splice(0).join("\n"));
        passed++;
        console.log(`✓ ${label}`);
      } catch (error) {
        fail(label, error);
        await snapshot(page, `${name}-${id}-error`).catch((e) => console.error(e.message));
        for (const message of errors.splice(0)) console.error(message);
      }
    }

    await page.goto(url);
    await page.waitForFunction(() => Boolean(window.__game));
    await scenario("perfect", "新存档第一关三星与进度写入", async () => {
      assert.equal((await state(page)).progress[0].stars, 0);
      await fit(page);
      await page.locator('[data-level="0"]').click();
      const initial = await state(page);
      await solder(page, 0);
      await solder(page, 1);
      const s = await power(page);
      assert.ok(s.result.success && s.result.stars === 3, "第一关未三星通电");
      assert.equal((await progress(page))?.[0]?.stars, 3, "第一关星级未写入存档");
      assert.equal(initial.ironTemp, 415, "新存档默认温度应为 415°C");
      assert.equal(s.powerRuns, 1);
      for (const j of s.joints) {
        assert.equal(j.quality, "完美");
        assert.ok(Math.abs(j.peak - 370.2920467543061) < 1e-9);
        assert.ok(Math.abs(j.tin - 0.8215) < 1e-9);
      }
    });
    await scenario("bridge", "桥连吸锡、补焊与复测", () => repair(page, name, "bridge"));
    await scenario("cold", "冷焊返修与复测", () => repair(page, name, "cold"));
    await scenario("temperature", "四档温控", async () => {
      await start(page, 0);
      const select = page.locator("#temp-select");
      await select.waitFor({ state: "visible" });
      for (const temp of [320, 350, 380, 415]) {
        await select.selectOption(String(temp));
        assert.equal((await state(page)).ironTemp, temp, `切换 ${temp}°C 失败`);
      }
    });
    await scenario("reload", "刷新保留温度、工具与通关进度", async () => {
      await start(page, 0);
      const before = await progress(page);
      assert.equal(before?.[0]?.stars, 3, "刷新前第一关进度已丢失");
      await page.locator("#temp-select").selectOption("350");
      await selectTool(page, "flux");
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__game));
      assert.deepEqual(await progress(page), before, "刷新后存档被改写");
      assert.deepEqual((await state(page)).progress, before, "刷新后未恢复通关进度");
      await start(page, 0);
      const restored = await state(page);
      assert.equal(restored.ironTemp, 350, "刷新后温度未恢复");
      assert.equal(restored.tool, "flux", "刷新后工具未恢复");
      assert.equal(await page.locator("#temp-select").inputValue(), "350");
    });
    await scenario("layout", "工作台无横向溢出", async () => {
      await start(page, 0);
      await fit(page);
    });
  } finally {
    await context.close();
    if (errors.length) fail(`${name} / 页面异常`, new Error(errors.join("\n")));
  }
}

let browser;
try {
  const { chromium } = createRequire(import.meta.url)("playwright");
  browser = await chromium.launch({ channel: process.env.HANJIE_BROWSER_CHANNEL });
  for (const device of devices) {
    try {
      await runDevice(browser, device);
    } catch (error) {
      fail(`${device.name} / 访问 ${url}`, error);
    }
  }
} catch (error) {
  fail("启动 Playwright", error);
} finally {
  if (browser) await browser.close().catch((e) => fail("关闭浏览器", e));
  console.log(`E2E 通过 ${passed}，失败 ${failed}`);
  if (failed) process.exitCode = 1;
}
