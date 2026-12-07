import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { readCatalog } from '../.agents/skills/spark/scripts/catalog.mjs';
import { observePage } from './catalog-audit-page.mjs';
import { canonicalPageType } from './catalog-audit-records.mjs';

const { values } = parseArgs({ options: {
  output: { type: 'string', default: 'artifacts/catalog-audit' },
  channel: { type: 'string' },
  workers: { type: 'string', default: '16' },
  phase: { type: 'string', default: 'primary' },
  site: { type: 'string', multiple: true },
  limit: { type: 'string', default: '6' },
  retry: { type: 'boolean', default: false },
  thin: { type: 'boolean', default: false },
  refresh: { type: 'boolean', default: false },
  'seed-links': { type: 'string' },
} });
const workers = Number(values.workers);
const limit = Number(values.limit);
if (!Number.isInteger(workers) || workers < 1 || workers > 32 || !Number.isInteger(limit) || limit < 1 || limit > 24) {
  throw new Error('Provide a worker count between 1 and 32 and a page limit between 1 and 24');
}
if (!['primary', 'existing', 'linked', 'deeper'].includes(values.phase)) throw new Error('Choose primary, existing, linked, or deeper');

const output = resolve(values.output);
await mkdir(output, { recursive: true });
const sites = readCatalog().sites.filter(site => !values.site || values.site.includes(site.id));
if (!sites.length) throw new Error('No matching catalog sites');
const knownLinks = values['seed-links'] ? JSON.parse(await readFile(values['seed-links'], 'utf8')) : {};
const browser = await chromium.launch({ channel: values.channel });
const normalizedHost = url => new URL(url).hostname.toLowerCase().replace(/^www\./, '');

function safeUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    if (!url.hostname.includes('.') || /(^localhost\.|\.local$|^(?:\d{1,3}\.){3}\d{1,3}$|^\[)/.test(url.hostname)) return;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (!['lang', 'locale'].includes(key) || !/^[a-z-]{2,15}$/i.test(url.searchParams.get(key))) url.searchParams.delete(key);
    }
    return url.href;
  } catch {}
}

function key(url) {
  const parsed = new URL(url);
  return normalizedHost(url) + parsed.pathname.replace(/\/+$/, '') + parsed.search;
}

const branded = /^(?:app|auth|account|accounts|login|signup|docs|developer|developers|help|support|dashboard|portal|blog|community)\./;
function related(siteUrl, candidate) {
  const left = normalizedHost(siteUrl);
  const right = normalizedHost(candidate);
  if (left === right) return true;
  const base = left.replace(branded, '');
  return right === base || branded.test(right) && right.replace(branded, '') === base;
}

const kinds = [
  ['login', /\b(?:log[ -]?in|sign[ -]?in)\b/i],
  ['signup', /\b(?:sign[ -]?up|register|create an? account)\b/i],
  ['pricing', /\b(?:pricing|plans|subscriptions?)\b/i],
  ['product', /\b(?:products?|platform|features|solutions|use cases)\b/i],
  ['services', /\b(?:services|capabilities|expertise|offerings)\b/i],
  ['work', /\b(?:selected work|our work|work|projects?|portfolio|showcase)\b/i],
  ['case-study', /\b(?:case stud(?:y|ies)|customer stor(?:y|ies)|success stor(?:y|ies))\b/i],
  ['customers', /\bcustomers\b/i],
  ['about', /\b(?:about|studio|agency|team|company|our story)\b/i],
  ['contact', /\b(?:contact|connect|say hi|get in touch)\b/i],
  ['docs', /\b(?:docs|documentation|developers?|guides?)\b/i],
  ['integrations', /\b(?:integrations?|partners?|extensions?)\b/i],
  ['blog', /\b(?:blog|news|newsroom|journal|insights|articles?)\b/i],
  ['resources', /\b(?:resources|templates|library|gallery|download|learn)\b/i],
  ['support', /\b(?:support|help|faq|questions)\b/i],
  ['careers', /\b(?:careers|jobs|hiring)\b/i],
  ['community', /\b(?:community|events|webinars)\b/i],
  ['changelog', /\b(?:change ?log|release notes|what.s new|updates)\b/i],
  ['security', /\b(?:security|trust center)\b/i],
  ['collection', /\b(?:collection|shop|products|store)\b/i],
];
const ignore = /\b(?:privacy|terms|cookies?|settings|logout|signout|unsubscribe|delete|checkout|cart|rss|payment|password-reset|reset-password|forgot-password|unsubscribe|callback|oauth|wp-admin|assets?|sitemap|search)\b/i;
const generic = /^(?:home|menu|skip to content|learn more|explore|view all|more|view project|see details|read more|next)$/i;

function infer(link, url, sourceType) {
  const path = new URL(url).pathname;
  const pathWords = path.replaceAll(/[/_-]+/g, ' ').trim();
  const label = link.label;
  // Authentication entry requires visible text or a route explicitly named for it.
  for (const [kind, matcher] of kinds.slice(0, 2)) {
    if (matcher.test(label) || matcher.test(pathWords)) return kind;
  }
  const named = kinds.slice(2).find(([, matcher]) => matcher.test(label));
  const byPath = kinds.slice(2).find(([, matcher]) => matcher.test(pathWords));
  const depth = path.split('/').filter(Boolean).length;
  if (depth > 1 && ['work', 'customers', 'case-study'].includes(byPath?.[0])) return 'case-study';
  if (depth > 1 && byPath?.[0] === 'blog') return 'article';
  if (depth > 1 && byPath?.[0] === 'collection') return 'product';
  if (named || byPath) return (named ?? byPath)[0];
  if (sourceType === 'work' && !generic.test(label)) return 'case-study';
  if (sourceType === 'blog' && !generic.test(label)) return 'article';
  if (link.navigation && !generic.test(label) && path !== '/' && /[\p{L}\p{N}]/u.test(label)) return 'content';
}

function discover(site, pages, existing, pageLimit) {
  const candidates = [];
  for (const page of pages.filter(page => page.desktop?.links?.length)) {
    const urls = [site.pageUrl, page.resolved, ...(site.pages ?? []).map(page => page.url)];
    for (const link of page.desktop.links) {
      const url = safeUrl(link.url);
      if (!url || existing.has(key(url)) || ignore.test(new URL(url).pathname) || !urls.some(base => related(base, url))) continue;
      if (/\.[a-z\d]{1,5}$/i.test(new URL(url).pathname) || /log\s*out|sign\s*out/i.test(link.label)) continue;
      const type = canonicalPageType(url, infer(link, url, page.target.type));
      if (!type) continue;
      const priority = kinds.findIndex(([kind]) => kind === type);
      candidates.push({ url, label: generic.test(link.label) ? '' : link.label, type, source: page.resolved, score: (priority < 0 ? kinds.length : priority) + (link.navigation ? 0 : 6) });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const seen = new Set(existing);
  const counts = new Map();
  const found = [];
  for (const record of candidates) {
    const id = key(record.url);
    if (seen.has(id)) continue;
    seen.add(id);
    const count = counts.get(record.type) ?? 0;
    const quota = ['case-study', 'product', 'article', 'content', 'docs'].includes(record.type) ? 3 : 1;
    counts.set(record.type, count + 1);
    if (count < quota) found.push(record);
  }
  return { selected: found.slice(0, pageLimit), discovered: seen.size - existing.size };
}

async function renderOutline(page, options) {
  let timer;
  try {
    return await Promise.race([
      page.evaluate(observePage, options),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Rendered outline exceeded its deadline')), 18_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function inspect(context, target) {
  const page = await context.newPage();
  let step = 'navigation';
  try {
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    const blocked = ['*.mp4*', '*.m3u8*', '*.webm*', '*google-analytics.com/*', '*doubleclick.net/*', '*hotjar.com/*'];
    if (values.retry) blocked.push('*.woff*', '*.jpeg*', '*.jpg*', '*.webp*', '*.avif*');
    await session.send('Network.setBlockedURLs', { urls: blocked });
    const response = await page.goto(target.url, { waitUntil: 'commit', timeout: values.retry ? 19000 : 14500 });
    const resolved = safeUrl(page.url());
    if (!resolved) return { target, status: 'unavailable' };
    if (response.status() >= 400) {
      const status = [401, 403, 429].includes(response.status()) ? 'blocked' : 'unavailable';
      return { target, status, resolved, httpStatus: response.status() };
    }
    step = 'document';
    await page.waitForFunction(() => {
      const main = document.querySelector('main,[role="main"]') ?? document.body;
      if (!main) return false;
      const signals = main.querySelectorAll('h1,h2,canvas,video,form');
      return [...signals].some(element => element.getBoundingClientRect().height >= 18 && !element.closest('header,footer,[role="dialog"]'));
    }, undefined, { timeout: values.retry ? 10_000 : 6_100 }).catch(() => {});
    await page.waitForSelector('body', { state: 'attached', timeout: 5000 });
    const consent = page.getByRole('button', { name: /^(reject all|decline all|deny)(?:\s+(?:reject all|decline all|deny))*$/i }).first();
    if (await consent.isVisible()) await consent.click({ timeout: 1200 }).catch(() => {});
    step = 'outline';
    const accountEntry = target.type === 'login' || target.type === 'signup';
    const desktop = await renderOutline(page, { scroll: true, collectLinks: true, accountEntry });
    if (desktop.blocked || desktop.unavailable) return { target, status: desktop.blocked ? 'blocked' : 'unavailable', resolved };
    if (!desktop.sections.some(section => section.region === 'main')) return { target, status: 'no-visible-content', resolved, desktop };
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await renderOutline(page, { scroll: true, collectLinks: false, accountEntry }).catch(() => undefined);
    return { target, status: 'verified', resolved, desktop, mobile };
  } catch (error) {
    return { target, status: 'unavailable', step, failure: error.message.match(/ERR_[A-Z_]+/)?.[0] || (error.name === 'TimeoutError' ? 'timeout' : 'browser') };
  } finally {
    await page.close().catch(() => {});
  }
}

async function read(site, phase) {
  try {
    return JSON.parse(await readFile(resolve(output, phase, site.id + '.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function retryable(result) {
  if (values.thin && result.status === 'verified' && ['about', 'case-study', 'content', 'product', 'services', 'work'].includes(result.target.type) &&
      result.desktop.sections.filter(section => section.region === 'main').length < 3) return true;
  return result.status === 'no-visible-content' || result.status === 'unavailable' &&
    ![404, 410].includes(result.httpStatus) && !/ERR_NAME_NOT_RESOLVED|ERR_CERT|ERR_SSL/.test(result.failure ?? '');
}

async function audit(site) {
  const prior = await read(site, values.phase);
  if (prior && !values.retry && !values.refresh) return;
  if (prior && values.retry && !prior.results.some(result => retryable(result))) return;
  const dependency = { linked: 'primary', deeper: 'linked' }[values.phase];
  let prerequisite = dependency && await read(site, dependency);
  const deadline = Date.now() + 120_000;
  while (dependency && !prerequisite) {
    if (Date.now() >= deadline) throw new Error('Missing ' + dependency + ' evidence for ' + site.id);
    await delay(1400);
    prerequisite = await read(site, dependency);
  }
  const primary = await read(site, 'primary');
  const linked = await read(site, 'linked');
  const existing = await read(site, 'existing');
  const observedOnPrimary = [...(primary?.results ?? [])];
  if (knownLinks[site.id]?.length) {
    observedOnPrimary.push({
      target: { type: site.pageType.toLowerCase() }, resolved: site.pageUrl,
      desktop: { links: knownLinks[site.id].map(link => ({ url: link.href, label: link.label, navigation: true })) },
    });
  }
  const known = new Set([site.pageUrl, ...(site.pages ?? []).map(page => page.resolvedUrl || page.url)].map(key));
  const previous = [...(primary?.results ?? []), ...(linked?.results ?? [])];
  for (const result of previous) {
    known.add(key(result.target.url));
    if (result.resolved) known.add(key(result.resolved));
  }
  const queue = values.phase === 'primary' ?
    { selected: [{ url: site.pageUrl, type: site.pageType.toLowerCase(), label: site.name }], discovered: 1 } :
    values.phase === 'existing' ? { discovered: site.pages.length, selected: site.pages.map(page => ({
      url: page.url, type: page.type, label: page.title, source: page.discoveredFrom, pageId: page.id,
    })) } : discover(site, values.phase === 'linked' ? observedOnPrimary : [...(linked?.results ?? []), ...(existing?.results ?? [])], known, limit);
  const original = prior?.results ?? [];
  const targets = values.retry && prior ? original.filter(retryable).map(result => result.target) :
    values.refresh && prior ? queue.selected.filter(target => !original.some(result => key(result.target.url) === key(target.url))) : queue.selected;
  const results = [];
  if (targets.length) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
    try {
      for (const target of targets) results.push(await inspect(context, target));
    } finally {
      await context.close();
    }
  }
  const combined = new Map(original.map(result => [key(result.target.url), result]));
  for (const result of results) {
    const id = key(result.target.url);
    if (combined.get(id)?.status === 'verified' && result.status !== 'verified') continue;
    if (combined.get(id)?.status === 'verified' && result.status === 'verified' &&
        result.desktop.sections.filter(section => section.region === 'main').length <
        combined.get(id).desktop.sections.filter(section => section.region === 'main').length) continue;
    if (combined.get(id)?.status === 'no-visible-content' && result.status === 'unavailable') continue;
    combined.set(id, result);
  }
  const discovered = Math.max(prior?.discovered ?? 0, queue.discovered, combined.size);
  const path = resolve(output, values.phase, site.id + '.json');
  await writeFile(path + '.tmp', JSON.stringify({ siteId: site.id, discovered, results: [...combined.values()] }));
  await rename(path + '.tmp', path);
  console.log(site.id, discovered, ...results.map(result => result.status));
}

try {
  await mkdir(resolve(output, values.phase), { recursive: true });
  let cursor = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < sites.length) await audit(sites[cursor++]);
  }));
} finally {
  await browser.close();
}
