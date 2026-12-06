import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const catalogUrl = new URL('../references/catalog.json', import.meta.url);

export function readCatalog() {
  return JSON.parse(readFileSync(catalogUrl, 'utf8'));
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function httpsUrl(value, field) {
  const url = new URL(value);
  requireValue(url.protocol === 'https:' && !url.username && !url.password, field + ' must be an HTTPS URL without credentials');
  return url;
}

export function validateCatalog(catalog) {
  requireValue(catalog.schemaVersion === 1, 'Unsupported catalog version');
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(catalog.reviewedOn), 'Invalid review date');
  requireValue(Array.isArray(catalog.sites) && catalog.sites.length > 0, 'Catalog is empty');

  const ids = new Set();
  const domains = new Set();
  let sectionCount = 0;
  for (const site of catalog.sites) {
    requireValue(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(site.id) && !ids.has(site.id), 'Invalid or duplicate site ID: ' + site.id);
    ids.add(site.id);
    requireValue(typeof site.name === 'string' && site.name.trim(), site.id + ' needs a name');
    const host = httpsUrl(site.pageUrl, site.id + '.pageUrl').hostname.replace(/^www\./, '');
    requireValue(!domains.has(host), 'Duplicate website: ' + host);
    domains.add(host);
    const source = httpsUrl(site.discoveryUrl, site.id + '.discoveryUrl');
    requireValue(source.hostname.replace(/^www\./, '') === 'saaspo.com' && /^\/(pages|sections)\/[^/]+$/.test(source.pathname), site.id + ' needs a specific Saaspo listing');
    requireValue(Array.isArray(site.sections) && site.sections.length > 0, site.id + ' needs a section');
    const locators = new Set();
    for (const section of site.sections) {
      for (const field of ['type', 'locate', 'observation', 'bestFor']) {
        requireValue(typeof section[field] === 'string' && section[field].trim(), site.id + ' has an empty ' + field);
      }
      requireValue(!locators.has(section.locate), site.id + ' has a duplicate section locator');
      locators.add(section.locate);
      requireValue(Array.isArray(section.tags) && section.tags.length > 0 && section.tags.every(tag => typeof tag === 'string' && tag.trim()), site.id + ' needs search tags');
      sectionCount += 1;
    }
  }
  return { sites: domains.size, sections: sectionCount };
}

const synonyms = {
  'call to action': 'cta',
  'customer stories': 'case studies',
  'customer story': 'case study',
  'frequently asked questions': 'faq',
  'social proof': 'testimonials',
  'feature matrix': 'comparison table',
  'above the fold': 'hero',
};

function words(value) {
  let normalized = value.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const [phrase, alias] of Object.entries(synonyms)) {
    normalized = normalized.replaceAll(phrase, alias);
  }
  return new Set(normalized.split(/\s+/).filter(word => word.length > 1).map(word => {
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    return word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
  }));
}

export function searchCatalog(catalog, query, limit = 8) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Limit must be a positive integer');
  const terms = words(query);
  const results = [];
  for (const site of catalog.sites) {
    for (const section of site.sections) {
      const weights = [
        [10, words(section.type)], [8, words(site.name)], [6, words(section.tags.join(' '))],
        [4, words(section.bestFor)], [2, words(section.observation + ' ' + section.locate)],
      ];
      let score = 0;
      const matches = [];
      for (const term of terms) {
        const weight = weights.find(([, tokens]) => tokens.has(term))?.[0] ?? 0;
        if (weight) matches.push(term);
        score += weight;
      }
      if (score) results.push({ site: site.name, pageUrl: site.pageUrl, discoveryUrl: site.discoveryUrl, ...section, score, matches });
    }
  }
  return results.sort((a, b) => b.score - a.score || b.matches.length - a.matches.length || a.site.localeCompare(b.site)).slice(0, limit);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , command, ...args] = process.argv;
    const catalog = readCatalog();
    if (command === 'validate') {
      console.log(JSON.stringify(validateCatalog(catalog)));
    } else if (command === 'search') {
      const options = [...args];
      const limitFlag = options.indexOf('--limit');
      const limit = limitFlag < 0 ? undefined : Number(options.splice(limitFlag, 2)[1]);
      if (!options.length) throw new Error('Provide a section or layout brief to search');
      console.log(JSON.stringify(searchCatalog(catalog, options.join(' '), limit), null, 2));
    } else {
      throw new Error('Usage: node catalog.mjs validate | search <brief> [--limit N]');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
