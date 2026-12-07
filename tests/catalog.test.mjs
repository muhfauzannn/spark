import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { describeSite, readCatalog, searchCatalog, validateCatalog } from '../.agents/skills/spark/scripts/catalog.mjs';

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
  const { sites, pages, sections, loginPages, signupPages } = validateCatalog(catalog);
  assert.equal(sites, 50);
  assert.ok(pages >= 300);
  assert.ok(sections >= 2000);
  assert.ok(loginPages >= 20);
  assert.ok(signupPages >= 15);
  assert.ok(catalog.sites.every(site => site.pages.length >= 2 && site.access.login && site.access.signup));
  const types = new Set(catalog.sites.flatMap(({ sections }) => sections.map(({ type }) => type)));
  assert.ok(types.has('Hero') && types.has('Pricing comparison') && types.has('Integration directory'));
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
