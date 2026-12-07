import { existsSync, realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const defaults = { geometryPx: 1, timingMs: 1, maxPixelDiffRatio: 0.01, pixelColorThreshold: 0.1 };

function flagDelta(differences, path, expected, actual, tolerance) {
  if (typeof expected === 'number' && typeof actual === 'number' && Math.abs(actual - expected) <= tolerance) return;
  if (!isDeepStrictEqual(expected, actual)) differences.push({ path, expected, actual, tolerance });
}

async function compareImage({ beforeDir, afterDir, diffDir, before, after, thresholds, differences }) {
  const [left, right] = await Promise.all([
    readFile(join(beforeDir, before.screenshot)).then(PNG.sync.read),
    readFile(join(afterDir, after.screenshot)).then(PNG.sync.read),
  ]);
  if (left.width !== right.width || left.height !== right.height) {
    flagDelta(differences, before.label + '.imageSize', [left.width, left.height], [right.width, right.height]);
    return { label: before.label, differentPixels: null, ratio: null, comparable: false };
  }
  const diff = new PNG({ width: left.width, height: left.height });
  const differentPixels = pixelmatch(left.data, right.data, diff.data, left.width, left.height, { threshold: thresholds.pixelColorThreshold });
  const ratio = differentPixels / (left.width * left.height);
  if (ratio > thresholds.maxPixelDiffRatio) differences.push({ path: before.label + '.pixelDiffRatio', actual: ratio, max: thresholds.maxPixelDiffRatio });
  if (differentPixels) await writeFile(join(diffDir, before.label + '.png'), PNG.sync.write(diff));
  return { label: before.label, differentPixels, ratio, comparable: true };
}

export async function compareCaptures(beforeDir, afterDir, diffDir, overrides = {}) {
  const thresholds = { ...defaults, ...overrides };
  if (Object.keys(overrides).some(key => !(key in defaults)) || Object.values(thresholds).some(value => !Number.isFinite(value) || value < 0) || thresholds.maxPixelDiffRatio > 1 || thresholds.pixelColorThreshold > 1) {
    throw new Error('Use valid geometryPx, timingMs, maxPixelDiffRatio and pixelColorThreshold tolerances');
  }
  const [baseline, implementation] = await Promise.all([beforeDir, afterDir].map(
    directory => readFile(join(directory, 'capture.json'), 'utf8').then(JSON.parse),
  ));
  if (baseline.schemaVersion !== 1 || implementation.schemaVersion !== 1) throw new Error('Unsupported capture version');

  const differences = [];
  const images = [];
  for (const key of ['browser', 'settings']) flagDelta(differences, key, baseline[key], implementation[key]);
  const names = captures => captures.viewports.map(({ name }) => name);
  flagDelta(differences, 'viewports', names(baseline), names(implementation));
  await mkdir(diffDir, { recursive: true });

  for (const before of baseline.viewports) {
    const after = implementation.viewports.find(viewport => viewport.name === before.name);
    if (!after) continue;
    for (const key of ['width', 'height', 'hasTouch']) flagDelta(differences, before.name + '.' + key, before[key], after[key]);
    flagDelta(differences, before.name + '.animationCount', before.animations.length, after.animations.length);
    for (const [index, animation] of before.animations.entries()) {
      const actual = after.animations[index];
      if (!actual) continue;
      const path = before.name + '.animations[' + index + '].';
      for (const key of ['target', 'pseudoElement', 'property', 'keyframes']) flagDelta(differences, path + key, animation[key], actual[key]);
      for (const [key, value] of Object.entries(animation.timing)) {
        const tolerance = ['delay', 'duration', 'endDelay'].includes(key) ? thresholds.timingMs : 0;
        flagDelta(differences, path + 'timing.' + key, value, actual.timing[key], tolerance);
      }
    }

    const labels = viewport => viewport.frames.map(({ label }) => label);
    flagDelta(differences, before.name + '.frames', labels(before), labels(after));
    for (const expected of before.frames) {
      const actual = after.frames.find(frame => frame.label === expected.label);
      if (!actual) continue;
      flagDelta(differences, expected.label + '.offsetMs', expected.offsetMs, actual.offsetMs, 0);
      flagDelta(differences, expected.label + '.targets', Object.keys(expected.elements).sort(), Object.keys(actual.elements).sort());
      for (const [target, metrics] of Object.entries(expected.elements)) {
        if (!actual.elements[target]) continue;
        for (const [key, value] of Object.entries(metrics)) {
          const tolerance = ['x', 'y', 'width', 'height'].includes(key) ? thresholds.geometryPx : 0;
          flagDelta(differences, expected.label + '.' + target + '.' + key, value, actual.elements[target][key], tolerance);
        }
      }
      images.push(await compareImage({ beforeDir, afterDir, diffDir, before: expected, after: actual, thresholds, differences }));
    }
  }
  const result = { passed: differences.length === 0, thresholds, differences, images };
  await writeFile(join(diffDir, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (existsSync(process.argv[1] ?? '') && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [, , before, after, diff, toleranceFile] = process.argv;
    if (!before || !after || !diff) throw new Error('Usage: node compare.mjs <baseline-dir> <implementation-dir> <diff-dir> [tolerances.json]');
    const overrides = toleranceFile ? JSON.parse(await readFile(toleranceFile, 'utf8')) : {};
    const result = await compareCaptures(before, after, diff, overrides);
    console.log(JSON.stringify({ passed: result.passed, differences: result.differences.length, report: join(diff, 'comparison.json') }));
    if (!result.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
