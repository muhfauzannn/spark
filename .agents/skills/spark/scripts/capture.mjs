import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const settings = { deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', reducedMotion: 'no-preference' };
const trackingKey = '__sparkReferenceAnimations';

function validateScenario(scenario) {
  const { url, section, viewports, framesMs = [], interaction, targets = {}, mask = [] } = scenario;
  const destination = new URL(url);
  if (!['http:', 'https:'].includes(destination.protocol) || destination.username || destination.password) throw new Error('Use an ordinary HTTP(S) URL');
  if (typeof section !== 'string' || !section.trim()) throw new Error('A section selector is required');
  if (!viewports?.length || viewports.some(({ name, width, height }) => !/^[a-z][a-z0-9-]*$/.test(name) || ![width, height].every(number => Number.isSafeInteger(number) && number > 0))) {
    throw new Error('Provide named viewports with positive integer dimensions');
  }
  if (new Set(viewports.map(({ name }) => name)).size !== viewports.length) throw new Error('Viewport names must be unique');
  if (!Array.isArray(framesMs) || framesMs.some((ms, index) => !Number.isSafeInteger(ms) || ms < 0 || ms <= (framesMs[index - 1] ?? -1)) || (framesMs.length && !interaction)) {
    throw new Error('Provide increasing nonnegative frame offsets and an interaction');
  }
  if (Object.values(targets).some(selector => typeof selector !== 'string' || !selector) || !Array.isArray(mask) || mask.some(selector => typeof selector !== 'string' || !selector)) {
    throw new Error('Use CSS selectors for target and mask elements');
  }
  if (interaction?.type === 'scroll' && !Number.isSafeInteger(interaction.y)) throw new Error('Provide an integer scroll position');
  if (interaction && interaction.type !== 'scroll' && (!['click', 'hover', 'focus', 'press', 'tap'].includes(interaction.type) || typeof interaction.target !== 'string' || (interaction.type === 'press' && !interaction.key))) {
    throw new Error('Provide a supported interaction, its target selector, and a key for press');
  }
}

async function runInteraction(page, section, interaction) {
  if (interaction.type === 'scroll') {
    await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), interaction.y);
    return;
  }
  const target = section.locator(interaction.target);
  if (interaction.type === 'press') {
    await target.press(interaction.key);
    return;
  }
  await target[interaction.type]();
}

async function recordAnimations(section, targets) {
  return section.evaluate((root, { key, targets }) => {
    root.getBoundingClientRect();
    const baseline = window[key].baseline;
    const animations = root.getAnimations({ subtree: true }).filter(animation => {
      return !baseline.has(animation) && animation.effect && animation.timeline instanceof DocumentTimeline;
    });
    window[key].active = animations;
    return animations.map(animation => {
      animation.pause();
      animation.currentTime = 0;
      const { delay, duration, endDelay, easing, direction, fill, iterations, iterationStart } = animation.effect.getTiming();
      const target = animation.effect.target;
      const label = Object.entries(targets).find(([, selector]) => root.querySelector(selector) === target)?.[0] ?? (target === root ? '$section' : target?.localName);
      return {
        target: label ?? 'unknown',
        pseudoElement: animation.effect.pseudoElement ?? null,
        property: animation.transitionProperty ?? null,
        timing: { delay, duration, endDelay, easing, direction, fill, iterations: String(iterations), iterationStart },
        keyframes: animation.effect.getKeyframes(),
      };
    });
  }, { key: trackingKey, targets });
}

async function recordFrame(section, targets, mask, output, label, offsetMs = null) {
  if (offsetMs !== null) {
    await section.evaluate((_, { key, offsetMs }) => {
      for (const animation of window[key].active) animation.currentTime = offsetMs;
    }, { key: trackingKey, offsetMs });
  }
  const measurements = await section.evaluate((root, targets) => {
    const origin = root.getBoundingClientRect();
    const result = {};
    for (const [name, selector] of [['$section', null], ...Object.entries(targets)]) {
      const matches = selector ? root.querySelectorAll(selector) : [root];
      if (matches.length !== 1) throw new Error('Expected exactly one element for ' + name);
      const node = matches[0];
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      result[name] = {
        x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height,
        display: style.display, opacity: Number(style.opacity), transform: style.transform,
      };
    }
    return { scrollY: window.scrollY, elements: result };
  }, targets);
  const screenshot = label + '.png';
  await section.screenshot({
    path: join(output, screenshot), animations: 'allow', caret: 'hide',
    mask: mask.map(selector => section.locator(selector)), maskColor: '#777777',
  });
  return { label, offsetMs, screenshot, ...measurements };
}

export async function captureScenario(scenario, outputDir, { channel = process.env.SPARK_BROWSER_CHANNEL } = {}) {
  validateScenario(scenario);
  const { url, section: selector, targets = {}, mask = [], viewports, interaction, framesMs = [] } = scenario;
  const output = resolve(outputDir);
  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);
  const browser = await chromium.launch({ channel });
  const report = { schemaVersion: 1, url, browser: browser.version(), settings, viewports: [] };
  try {
    for (const { name, width, height, hasTouch = false } of viewports) {
      const context = await browser.newContext({ ...settings, viewport: { width, height }, hasTouch });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (response?.status() >= 400) throw new Error('Navigation returned HTTP ' + response.status() + ': ' + url);
        const section = page.locator(selector);
        await section.waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await section.scrollIntoViewIfNeeded();
        for (const maskSelector of mask) {
          if (!(await section.locator(maskSelector).count())) throw new Error('Mask selector did not match: ' + maskSelector);
        }
        const runs = { name, width, height, hasTouch, resolvedUrl: page.url(), animations: [], frames: [] };
        runs.frames.push(await recordFrame(section, targets, mask, output, name + '-before'));
        if (interaction) {
          await section.evaluate((root, key) => {
            window[key] = { baseline: new Set(root.getAnimations({ subtree: true })) };
          }, trackingKey);
          await runInteraction(page, section, interaction);
          if (framesMs.length) {
            runs.animations = await recordAnimations(section, targets);
            if (!runs.animations.length) throw new Error(name + ': no new inspectable, time-based animations after interaction');
            for (const offset of framesMs) {
              runs.frames.push(await recordFrame(section, targets, mask, output, name + '-' + offset + 'ms', offset));
            }
          } else {
            runs.frames.push(await recordFrame(section, targets, mask, output, name + '-after'));
          }
        }
        report.viewports.push(runs);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(join(output, 'capture.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

if (existsSync(process.argv[1] ?? '') && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [, , scenarioFile, output] = process.argv;
    if (!scenarioFile || !output) throw new Error('Usage: node capture.mjs <scenario.json> <new-output-directory>');
    const report = await captureScenario(JSON.parse(await readFile(scenarioFile, 'utf8')), output);
    console.log('Captured ' + report.viewports.length + ' viewport(s) in ' + output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
