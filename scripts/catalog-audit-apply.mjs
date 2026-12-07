import { atomicWrite, mergeObservation, normalizeDestination, slug, classifyAccount, canonicalPageType, cleanLabel } from './catalog-audit-records.mjs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { validateCatalog } from '../.agents/skills/spark/scripts/catalog.mjs';

const { values } = parseArgs({ options: {
  input: { type: 'string', default: 'artifacts/catalog-audit' },
  baseline: { type: 'string' },
  date: { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
} });
if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date ?? '')) throw new Error('Provide --date YYYY-MM-DD');
const root = new URL('../.agents/skills/spark/references/', import.meta.url);
const catalogPath = new URL('catalog.json', root);
const baselineRoot = values.baseline ? pathToFileURL(resolve(values.baseline) + sep) : root;
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const catalog = await readJson(new URL('catalog.json', baselineRoot));
const phases = ['primary', 'existing', 'linked', 'deeper'];
const outcomes = {};
const inventories = new Map();

async function load(site, phase) {
  try {
    return await readJson(resolve(values.input, phase, site.id + '.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function pageId(page, inventory) {
  const base = slug(new URL(page.resolved).pathname) || page.target.type;
  const used = new Set(['primary', ...inventory.pages.map(page => page.id)]);
  let id = base;
  for (let position = 2; used.has(id); position++) id = base + '-' + position;
  return id;
}

for (const site of catalog.sites) {
  const runs = await Promise.all(phases.map(phase => load(site, phase)));
  const inventoryPath = new URL(site.pageInventory, root);
  const inventory = await readJson(new URL(site.pageInventory, baselineRoot));
  const before = JSON.stringify(values.baseline ? await readJson(inventoryPath) : inventory);
  inventories.set(site.id, { path: inventoryPath, inventory, before });
  if (!runs.some(Boolean)) continue;
  inventory.publicReview ??= { reviewedOn: values.date, phases: {} };
  inventory.publicReview.reviewedOn = values.date;
  for (const [index, run] of runs.entries()) {
    if (!run) continue;
    const phase = phases[index];
    const review = { discovered: run.discovered, attempts: [] };
    inventory.publicReview.phases[phase] = review;
    for (const evidence of run.results) {
      const { target, status, resolved, httpStatus, failure } = evidence;
      if (phase !== 'primary' && phase !== 'existing') target.type = canonicalPageType(resolved || target.url, target.type);
      const record = { url: target.url, type: target.type, outcome: status };
      if (resolved && resolved !== target.url) record.resolvedUrl = resolved;
      if (httpStatus) record.httpStatus = httpStatus;
      if (failure) record.failure = failure;
      review.attempts.push(record);
      if (status !== 'verified') {
        if (inventory.access[target.type]?.status === 'not-reviewed') {
          inventory.access[target.type] = { status: status === 'blocked' ? 'blocked' : 'unavailable', url: target.url };
        }
        continue;
      }
      if (phase === 'primary') {
        // A redirect to another host can be a retired site or a different product.
        if (!normalizeDestination(resolved).startsWith(normalizeDestination(site.pageUrl).split('/')[0] + '/')) {
          record.outcome = 'redirected';
          continue;
        }
        site.sections = mergeObservation(site.sections, evidence, target.type);
        site.sectionReview = { reviewedOn: values.date, depth: recordsDepth(evidence) };
        record.pageId = 'primary';
        continue;
      }
      const account = target.type === 'login' || target.type === 'signup';
      const matched = inventory.pages.find(page => page.id === target.pageId || [page.url, page.resolvedUrl].filter(Boolean)
        .some(url => normalizeDestination(url) === normalizeDestination(resolved)));
      if (!matched && normalizeDestination(site.pageUrl) === normalizeDestination(resolved)) {
        record.outcome = 'already-indexed';
        record.pageId = 'primary';
        continue;
      }
      if (account && !classifyAccount(evidence, target.type)) {
        record.outcome = 'other-page';
        if (['not-reviewed','unavailable'].includes(inventory.access[target.type].status)) {
          inventory.access[target.type] = { status: 'other-page', url: target.url };
        }
        continue;
      }
      const sections = mergeObservation(matched?.sections ?? [], evidence, matched?.type ?? target.type);
      if (!sections.some(section => section.region === 'main')) {
        record.outcome = 'no-visible-content';
        continue;
      }
      let page = matched;
      if (!page) {
        const name = cleanLabel(target.label || evidence.desktop.title || target.type);
        const patterns = [...new Set(sections.filter(section => section.region === 'main').map(section => section.type.toLowerCase()))].slice(0, 4);
        page = {
          id: pageId(evidence, inventory), type: target.type, url: target.url,
          title: name, summary: `Public ${target.type} page with ${patterns.join(', ')} sections.`,
          discoveredFrom: target.source || site.pageUrl,
        };
        if (resolved !== target.url) page.resolvedUrl = resolved;
        inventory.pages.push(page);
      } else if (phase !== 'existing') {
        record.outcome = 'already-indexed';
      }
      page.sections = sections;
      page.sectionReview = { reviewedOn: values.date, depth: recordsDepth(evidence) };
      record.pageId = page.id;
      if (account && page.type === target.type && inventory.access[target.type].status !== 'observed') {
        inventory.access[target.type] = { status: 'observed', url: page.url, pageId: page.id };
      }
    }
    for (const attempt of review.attempts) outcomes[attempt.outcome] = (outcomes[attempt.outcome] ?? 0) + 1;
  }
}

catalog.reviewedOn = values.date;
const hydrated = { ...catalog, sites: catalog.sites.map(site => {
  const { pages, access, publicReview } = inventories.get(site.id).inventory;
  return { ...site, pages, access, publicReview };
}) };
const totals = validateCatalog(hydrated);
if (!values['dry-run']) {
  for (const { path, inventory, before } of inventories.values()) {
    if (JSON.stringify(inventory) !== before) await atomicWrite(path, inventory);
  }
  await atomicWrite(catalogPath, catalog);
}
console.log(JSON.stringify({ totals, outcomes }));

function recordsDepth(evidence) {
  return { desktopHeightPx: evidence.desktop.height, ...(evidence.mobile?.sections.length ? { mobileHeightPx: evidence.mobile.height } : {}) };
}
