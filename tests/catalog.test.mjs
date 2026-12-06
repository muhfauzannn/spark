import assert from 'node:assert/strict';
import test from 'node:test';
import { readCatalog, searchCatalog, validateCatalog } from '../.agents/skills/spark/scripts/catalog.mjs';

const catalog = readCatalog();

test('the seed meets the fifty unique live destinations target', () => {
  const { sites, sections } = validateCatalog(catalog);
  assert.equal(sites, 50);
  assert.ok(sections >= 50);
  const types = new Set(catalog.sites.flatMap(({ sections }) => sections.map(({ type }) => type)));
  assert.ok(types.has('Hero') && types.has('Pricing comparison') && types.has('Integration directory'));
});

test('section searches prefer the requested job and return original page URLs', () => {
  const pricing = searchCatalog(catalog, 'pricing comparison table billing', 4);
  assert.ok(pricing.length === 4);
  assert.equal(pricing[0].type, 'Pricing comparison');
  assert.ok(pricing.every(result => catalog.sites.some(site => site.name === result.site && site.pageUrl === result.pageUrl)));
  assert.ok(pricing.every(({ discoveryUrl }) => discoveryUrl === undefined));
  assert.equal(searchCatalog(catalog, 'integration directories by category', 1)[0].type, 'Integration directory');
  assert.deepEqual(searchCatalog(catalog, 'zymurgy'), []);
});
