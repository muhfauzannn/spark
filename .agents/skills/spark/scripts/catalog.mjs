import { existsSync, readFileSync, realpathSync } from 'node:fs';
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
    requireValue(typeof site.pageType === 'string' && site.pageType.trim(), site.id + ' needs a page type');
    requireValue(typeof site.summary === 'string' && site.summary.trim(), site.id + ' needs a site summary');
    const host = httpsUrl(site.pageUrl, site.id + '.pageUrl').hostname.replace(/^www\./, '');
    requireValue(!domains.has(host), 'Duplicate website: ' + host);
    domains.add(host);
    requireValue(Array.isArray(site.sections) && site.sections.length >= 3, site.id + ' needs a page outline');
    requireValue(site.sections[0].region === 'header' && site.sections.at(-1).region === 'footer', site.id + ' needs ordered navigation and footer entries');
    const locators = new Set();
    for (const [index, section] of site.sections.entries()) {
      for (const field of ['type', 'locate', 'observation', 'bestFor']) {
        requireValue(typeof section[field] === 'string' && section[field].trim(), site.id + ' has an empty ' + field);
      }
      if (index > 0 && index < site.sections.length - 1) {
        requireValue(section.region === 'main', site.id + ' has a section outside its page outline');
      }
      const layouts = Object.entries(section.layout ?? {});
      requireValue(layouts.length && layouts.every(([viewport, layout]) =>
        ['desktop', 'mobile'].includes(viewport) && Number.isInteger(layout?.anchorY) && layout.anchorY >= 0
      ), site.id + ' needs rendered layout evidence for ' + section.locate);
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
        [4, words(section.bestFor)], [4, words(section.controls?.map(control => control.label).join(' ') ?? '')],
        [2, words(section.observation + ' ' + section.locate)],
      ];
      let score = 0;
      const matches = [];
      for (const term of terms) {
        const weight = weights.find(([, tokens]) => tokens.has(term))?.[0] ?? 0;
        if (weight) matches.push(term);
        score += weight;
      }
      if (score) results.push({ site: site.name, pageUrl: site.pageUrl, ...section, score, matches });
    }
  }
  return results.sort((a, b) => b.score - a.score || b.matches.length - a.matches.length || a.site.localeCompare(b.site)).slice(0, limit);
}

export function describeSite(catalog, name) {
  const key = name.trim().toLowerCase();
  const site = catalog.sites.find(site => site.id === key || site.name.toLowerCase() === key);
  if (!site) throw new Error('Unknown website: ' + name);
  const lines = ['# ' + site.name, '', site.pageUrl, '', site.pageType + ' page. ' + site.summary];
  for (const [index, section] of site.sections.entries()) {
    lines.push('', '## ' + (index + 1) + '. ' + section.locate + ' (' + section.type + ')', '', section.observation, '', '**Use for** ' + section.bestFor, '');
    for (const [viewport, layout] of Object.entries(section.layout)) {
      const details = ['position ' + layout.anchorY + ' px from top'];
      if (layout.wrapperWidthPx) details.push('wrapper width ' + layout.wrapperWidthPx + ' px');
      if (layout.innerColumns) details.push(layout.innerColumns + ' columns in a measured ' + layout.innerDisplay + ' group');
      if (layout.headingColumns) details.push(layout.headingColumns + ' headings in one row');
      lines.push('- ' + viewport + ' — ' + details.join(', '));
    }
    for (const [kind, elements] of Object.entries(section.elements ?? {})) {
      lines.push('- ' + kind + ' — ' + elements.join(', '));
    }
    if (section.controls?.length) {
      lines.push('- controls — ' + section.controls.map(({ type, label }) => label + ' (' + type + ')').join(', '));
    }
  }
  return lines.join('\n');
}

if (existsSync(process.argv[1] ?? '') && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [, , command, ...args] = process.argv;
    const catalog = readCatalog();
    if (command === 'validate') {
      console.log(JSON.stringify(validateCatalog(catalog)));
    } else if (command === 'site') {
      console.log(describeSite(catalog, args.join(' ')));
    } else if (command === 'search') {
      const options = [...args];
      const limitFlag = options.indexOf('--limit');
      const limit = limitFlag < 0 ? undefined : Number(options.splice(limitFlag, 2)[1]);
      if (!options.length) throw new Error('Provide a section or layout brief to search');
      console.log(JSON.stringify(searchCatalog(catalog, options.join(' '), limit), null, 2));
    } else {
      throw new Error('Usage: node catalog.mjs validate | site <website> | search <brief> [--limit N]');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
