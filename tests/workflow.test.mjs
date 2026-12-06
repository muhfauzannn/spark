import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { captureScenario } from '../.agents/skills/ui-reference-lab/scripts/capture.mjs';
import { compareCaptures } from '../.agents/skills/ui-reference-lab/scripts/compare.mjs';

const pages = {
  '/reference': new URL('./fixtures/reference.html', import.meta.url),
  '/implementation': new URL('./fixtures/implementation.html', import.meta.url),
};
const scenario = {
  viewports: [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 390, height: 700, hasTouch: true }],
  interaction: { type: 'click', target: 'button' },
  framesMs: [0, 180, 480],
};
const referenceSelectors = {
  section: '.reference', targets: { copy: '.message', media: '.media', note: '.note' }, mask: ['.media'],
};
const implementationSelectors = {
  section: 'article', targets: { copy: '.intro-copy', media: '.placeholder', note: '.field-note' }, mask: ['.placeholder'],
};

test('a responsive section matches an authorized baseline and fails with a delayed trigger', { timeout: 60000 }, async (t) => {
  const fixtureDir = await mkdtemp(join(tmpdir(), 'zan-ui-e2e-'));
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (!Object.hasOwn(pages, path)) {
      response.writeHead(404).end();
      return;
    }
    try {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await readFile(pages[path]));
    } catch {
      response.writeHead(500).end();
    }
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(fixtureDir, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const baselineDir = join(fixtureDir, 'baseline');
  const baseline = await captureScenario({ ...scenario, ...referenceSelectors, url: baseUrl + '/reference' }, baselineDir);
  const [desktop, mobile] = baseline.viewports.map(({ frames }) => frames[0].elements);
  assert.ok(desktop.media.x > desktop.copy.x + desktop.copy.width);
  assert.ok(mobile.media.y > mobile.copy.y + mobile.copy.height);
  assert.equal(baseline.viewports[0].animations[0].timing.delay, 40);
  assert.ok(baseline.viewports[0].frames[2].elements.note.opacity > 0);
  assert.ok(baseline.viewports[0].frames[2].elements.note.opacity < 1);

  const goodDir = join(fixtureDir, 'implementation');
  await captureScenario({ ...scenario, ...implementationSelectors, url: baseUrl + '/implementation' }, goodDir);
  const good = await compareCaptures(baselineDir, goodDir, join(fixtureDir, 'good-diff'), { maxPixelDiffRatio: 0 });
  assert.equal(good.passed, true, JSON.stringify(good.differences));
  assert.equal(good.images.length, 8);

  const slowDir = join(fixtureDir, 'slow');
  await captureScenario({ ...scenario, ...implementationSelectors, url: baseUrl + '/implementation?slow' }, slowDir);
  const slow = await compareCaptures(baselineDir, slowDir, join(fixtureDir, 'slow-diff'));
  assert.equal(slow.passed, false);
  assert.ok(slow.differences.some(({ path, expected, actual }) => path.endsWith('.timing.delay') && expected === 40 && actual === 120));
  assert.ok(slow.images.filter(({ label }) => label.endsWith('-480ms')).every(({ differentPixels }) => differentPixels === 0));
  assert.ok(slow.images.some(({ label, differentPixels }) => label.endsWith('-180ms') && differentPixels > 0));
});
