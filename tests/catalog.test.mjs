import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { describeSite, readCatalog, searchCatalog, summarizeCoverage, validateCatalog } from '../.agents/skills/spark/scripts/catalog.mjs';

const catalog = readCatalog();

test('the catalog command runs from a linked skill directory outside the repo', async (t) => {
  const installRoot = await mkdtemp(join(tmpdir(), 'spark-skill-test-'));
  t.after(() => rm(installRoot, { recursive: true, force: true }));
  const skillDir = fileURLToPath(new URL('../.agents/skills/spark/', import.meta.url));
  const installed = join(installRoot, 'spark');
  await symlink(skillDir, installed, 'junction');
  const output = execFileSync(process.execPath, [join(installed, 'scripts', 'catalog.mjs'), 'validate'], { cwd: installRoot, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), validateCatalog(catalog));
});

test('the seed includes fifty complete page inventories', () => {
  const seed = catalog.sites.filter(site => !site.collection);
  const { sites, pages, sections, loginPages, signupPages } = validateCatalog({ ...catalog, sites: seed });
  assert.equal(sites, 50);
  assert.ok(pages >= 300);
  assert.ok(sections >= 2000);
  assert.ok(loginPages >= 20);
  assert.ok(signupPages >= 15);
  assert.ok(seed.every(site => site.pages.length >= 2 && site.access.login && site.access.signup));
  const types = new Set(seed.flatMap(({ sections }) => sections.map(({ type }) => type)));
  assert.ok(types.has('Hero') && types.has('Pricing comparison') && types.has('Integration directory'));
});

test('every checked showcase destination has a recorded outcome and every indexed outcome points to a page', () => {
  const coverage = JSON.parse(readFileSync(new URL('../sources/reference-coverage.json', import.meta.url), 'utf8'));
  assert.deepEqual(coverage.collections.map(collection => collection.id), ['saaspo', 'osmo', 'gsap']);
  const byId = new Map(catalog.sites.map(site => [site.id, site]));
  const outcomes = new Set(['verified', 'already-indexed', 'blocked', 'unavailable', 'no-visible-content', 'insecure-redirect', 'redirected-off-project']);
  for (const collection of coverage.collections) {
    assert.ok(collection.destinations.length > 0);
    assert.equal(new Set(collection.destinations.map(entry => entry.url)).size, collection.destinations.length);
    if (collection.id === 'osmo') {
      assert.equal(collection.cards - collection.cardsWithoutDestination - collection.duplicateDestinationCards, collection.destinations.length);
    }
    if (collection.id === 'gsap') {
      assert.equal(collection.galleryCards + collection.featuredLinks - collection.linksWithoutWebsite - collection.duplicateDestinations, collection.destinations.length);
    }
    for (const entry of collection.destinations) {
      assert.ok(outcomes.has(entry.outcome), entry.url);
      if (entry.outcome !== 'verified' && entry.outcome !== 'already-indexed') continue;
      const site = byId.get(entry.siteId);
      assert.ok(site, entry.url);
      const page = site.pages.find(page => page.id === entry.pageId);
      const target = entry.pageId === 'primary' ? site.pageUrl : page?.resolvedUrl ?? page?.url;
      assert.equal(target?.replace(/:\/\/www\./, '://').replace(/\/$/, ''), (entry.resolvedUrl ?? entry.url).replace(/:\/\/www\./, '://').replace(/\/$/, ''));
    }
  }
});

test('source filters surface original showcase URLs and measured motion sections', () => {
  for (const collection of ['osmo', 'gsap']) {
    const matches = searchCatalog(catalog, 'scroll motion', 8, { collection, page: 'showcase', explore: true });
    assert.ok(matches.some(match => match.motion?.length > 0));
    assert.ok(matches.every(match => match.collection === collection && match.pageType === 'showcase'));
  }
  const scrollTrigger = searchCatalog(catalog, 'ScrollTrigger', 8, { collection: 'gsap' });
  assert.ok(scrollTrigger.some(match => match.galleryMotion?.includes('ScrollTrigger')));
});

test('a site outline preserves section order and shows the layout and controls', () => {
  const outline = describeSite(catalog, 'CodeRabbit');
  const headings = [...outline.matchAll(/^## \d+\. (.+) \(/gm)].map(match => match[1]);
  const site = catalog.sites.find(site => site.id === 'coderabbit');
  assert.deepEqual(headings, site.sections.map(section => section.locate));
  assert.match(outline, /4 headings in one row/);
  assert.match(outline, /Annual Plans saves 20% \(button\)/);
});

test('section searches prefer the requested job and return original page URLs', () => {
  const pricing = searchCatalog(catalog, 'pricing comparison table billing', 4);
  assert.ok(pricing.length === 4);
  assert.equal(pricing[0].type, 'Pricing comparison');
  assert.ok(pricing.every(result => catalog.sites.some(site =>
    site.name === result.site && (site.pageUrl === result.pageUrl || site.pages.some(page => page.url === result.pageUrl))
  )));
  assert.ok(pricing.every(({ discoveryUrl }) => discoveryUrl === undefined));
  assert.equal(searchCatalog(catalog, 'integration directories by category', 1)[0].type, 'Integration directory');
  assert.deepEqual(searchCatalog(catalog, 'zymurgy'), []);
});

test('lookup distinguishes public account entry from unavailable access', () => {
  const index = describeSite(catalog, 'Cal.com', { pages: true });
  assert.match(index, /login — observed/);
  assert.match(index, /signup — observed/);
  const login = describeSite(catalog, 'Cal.com', { page: '/auth/login' });
  assert.match(login, /https:\/\/app\.cal\.com\/auth\/login/);
  assert.match(login, /fields — Email \(email\), Password \(password\)/);
  assert.match(login, /Sign in with Google/);
  const blocked = describeSite(catalog, 'Cloudflare', { pages: true });
  assert.match(blocked, /login — blocked/);
  assert.throws(() => describeSite(catalog, 'Cloudflare', { page: 'login' }), /Use --pages to see coverage/);
});

test('page-aware search returns only the requested site and page type', () => {
  const results = searchCatalog(catalog, 'email password provider', 8, { page: 'login', site: 'cal-com' });
  assert.ok(results.length >= 2);
  assert.ok(results.every(row => row.site === 'Cal.com' && row.pageType === 'login' && row.pageUrl === 'https://app.cal.com/auth/login'));
  const fields = results.flatMap(result => result.fields ?? []).map(field => field.type);
  assert.ok(fields.includes('email') && fields.includes('password'));
  assert.deepEqual(searchCatalog(catalog, 'login form', 8, { page: 'login', site: 'Cloudflare' }), []);
});

test('the public page audit covers the catalog and indexes secondary case studies', () => {
  const coverage = summarizeCoverage(catalog);
  assert.equal(coverage.phases.primary.attempted, coverage.sites);
  assert.ok(coverage.phases.linked.attempted > 0 && coverage.phases.deeper.attempted > 0);
  assert.ok(coverage.sitesWithSecondaryPages > 61);
  const cases = searchCatalog(catalog, 'project case study', 5, { page: 'case-study', explore: true });
  assert.ok(cases.length > 0);
  assert.ok(cases.every(result => result.pageType === 'case-study' && result.pageId !== 'primary'));
});

test('exploration keeps a strong match and surfaces a relevant section below the fold', () => {
  const section = (locate, anchorY, tags, bestFor = '') => ({
    region: 'main', type: 'Feature', locate, tags, bestFor,
    observation: 'A demo', layout: { desktop: { anchorY } },
  });
  const fixture = {
    inspection: { desktop: { height: 900 } },
    sites: [
      {
        id: 'apex', name: 'Apex', pageType: 'Landing', pageUrl: 'https://apex.example/',
        sections: [section('Hero', 90, ['preview', 'tabs']), section('Second result', 400, ['preview', 'tabs'])],
      },
      {
        id: 'beacon', name: 'Beacon', pageType: 'Landing', pageUrl: 'https://beacon.example/',
        sections: [section('Lower product tour', 1650, ['preview'], 'Tabbed content'), section('Unrelated list', 2000, ['entries'])],
      },
    ],
  };
  assert.deepEqual(searchCatalog(fixture, 'tabbed preview', 2).map(result => result.locate), ['Hero', 'Second result']);
  assert.deepEqual(searchCatalog(fixture, 'tabbed preview', 2, { explore: true }).map(result => result.locate), ['Hero', 'Lower product tour']);
  assert.deepEqual(searchCatalog(fixture, 'tabbed preview', 2, { explore: true, site: 'Apex', page: 'landing' }).map(result => result.site), ['Apex', 'Apex']);
  assert.deepEqual(searchCatalog(fixture, 'tabbed preview', 2, { explore: true, page: 'login' }), []);
});
