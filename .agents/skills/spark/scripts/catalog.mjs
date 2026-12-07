import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const catalogUrl = new URL('../references/catalog.json', import.meta.url);

export function readCatalog() {
  const catalog = JSON.parse(readFileSync(catalogUrl, 'utf8'));
  if (catalog.schemaVersion === 1) return catalog;
  catalog.sites = catalog.sites.map(site => {
    requireValue(site.pageInventory === 'pages/' + site.id + '.json', site.id + ' needs a page inventory path');
    const inventory = JSON.parse(readFileSync(new URL(site.pageInventory, catalogUrl), 'utf8'));
    requireValue(inventory.siteId === site.id, 'Page inventory belongs to a different site: ' + site.id);
    return { ...site, pages: inventory.pages, access: inventory.access, publicReview: inventory.publicReview };
  });
  return catalog;
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function httpsUrl(value, field) {
  const url = new URL(value);
  requireValue(url.protocol === 'https:' && !url.username && !url.password, field + ' must be an HTTPS URL without credentials');
  return url;
}

function sitePages(site) {
  return [
    {
      id: 'primary', type: site.pageType.toLowerCase(), url: site.pageUrl,
      summary: site.summary, sections: site.sections, galleryMotion: site.galleryMotion, sectionReview: site.sectionReview,
    },
    ...(site.pages ?? []),
  ];
}

const pageTypes = new Set([
  'landing', 'login', 'signup', 'pricing', 'product', 'integrations', 'docs', 'about', 'customers', 'contact',
  'resources', 'security', 'careers', 'showcase', 'services', 'work', 'case-study', 'blog', 'article', 'support',
  'community', 'changelog', 'collection', 'content',
]);
const accessStates = new Set(['observed', 'not-linked', 'not-reviewed', 'unavailable', 'blocked', 'shared-destination', 'other-page']);
const collections = new Set(['saaspo', 'osmo', 'gsap']);
const reviewPhases = new Set(['primary', 'existing', 'linked', 'deeper']);
const reviewOutcomes = new Set(['verified', 'blocked', 'unavailable', 'no-visible-content', 'already-indexed', 'other-page', 'redirected']);

function validatePublicReview(site, pageIds) {
  if (!site.publicReview) return;
  const { reviewedOn, phases } = site.publicReview;
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn), site.id + ' has an invalid public review date');
  for (const [phase, { discovered, attempts }] of Object.entries(phases)) {
    requireValue(reviewPhases.has(phase) && Number.isInteger(discovered) && discovered >= attempts.length, site.id + ' has invalid ' + phase + ' coverage');
    const seen = new Set();
    for (const attempt of attempts) {
      const url = httpsUrl(attempt.url, site.id + '.publicReview').href;
      requireValue(!seen.has(url) && reviewOutcomes.has(attempt.outcome), site.id + ' has an invalid audit attempt');
      seen.add(url);
      if (attempt.resolvedUrl) httpsUrl(attempt.resolvedUrl, site.id + '.publicReview.resolvedUrl');
      if (attempt.pageId) requireValue(pageIds.has(attempt.pageId), site.id + ' has an audit entry without a page');
    }
  }
}

function validateSections(page, name) {
  requireValue(Array.isArray(page.sections) && page.sections.some(section => section.region === 'main'), name + ' needs a page outline');
  const regions = ['header', 'main', 'footer'];
  const locators = new Set();
  let previousRegion = -1;
  for (const [index, section] of page.sections.entries()) {
    const region = regions.indexOf(section.region);
    requireValue(region >= previousRegion && region >= 0, name + ' has a section outside its page outline');
    previousRegion = region;
    if (section.region === 'header') requireValue(index === 0, name + ' has more than one header');
    if (section.region === 'footer') requireValue(index === page.sections.length - 1, name + ' has more than one footer');
    for (const field of ['type', 'locate', 'observation', 'bestFor']) {
      requireValue(typeof section[field] === 'string' && section[field].trim(), name + ' has an empty ' + field);
    }
    const layouts = Object.entries(section.layout ?? {});
    requireValue(layouts.length && layouts.every(([viewport, layout]) =>
      ['desktop', 'mobile'].includes(viewport) && Number.isInteger(layout?.anchorY) && layout.anchorY >= 0
    ), name + ' needs rendered layout evidence for ' + section.locate);
    requireValue(!locators.has(section.locate), name + ' has a duplicate section locator');
    locators.add(section.locate);
    requireValue(Array.isArray(section.tags) && section.tags.length > 0 && section.tags.every(tag => typeof tag === 'string' && tag.trim()), name + ' needs search tags');
    if (section.fields) {
      requireValue(Array.isArray(section.fields) && section.fields.every(field =>
        typeof field.label === 'string' && field.label.trim() && typeof field.type === 'string'
      ), name + ' has invalid field metadata');
    }
    if (section.motion) {
      requireValue(Array.isArray(section.motion) && section.motion.every(sample =>
        typeof sample.element === 'string' && Number.isInteger(sample.fromY) && Number.isInteger(sample.toY) &&
        sample.toY > sample.fromY && Array.isArray(sample.properties) && sample.properties.length > 0 &&
        sample.properties.every(property => ['transform', 'opacity'].includes(property))
      ), name + ' has invalid scroll sample evidence');
    }
  }
}

export function validateCatalog(catalog) {
  requireValue([1, 2, 3].includes(catalog.schemaVersion), 'Unsupported catalog version');
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(catalog.reviewedOn), 'Invalid review date');
  requireValue(Array.isArray(catalog.sites) && catalog.sites.length > 0, 'Catalog is empty');

  const ids = new Set();
  const domains = new Set();
  let pageCount = 0;
  let sectionCount = 0;
  let loginPages = 0;
  let signupPages = 0;
  for (const site of catalog.sites) {
    requireValue(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(site.id) && !ids.has(site.id), 'Invalid or duplicate site ID: ' + site.id);
    ids.add(site.id);
    requireValue(typeof site.name === 'string' && site.name.trim(), site.id + ' needs a name');
    requireValue(typeof site.pageType === 'string' && site.pageType.trim(), site.id + ' needs a page type');
    requireValue(typeof site.summary === 'string' && site.summary.trim(), site.id + ' needs a site summary');
    const host = httpsUrl(site.pageUrl, site.id + '.pageUrl').hostname.replace(/^www\./, '');
    requireValue(!domains.has(host), 'Duplicate website: ' + host);
    domains.add(host);
    if (site.collection) {
      requireValue(catalog.schemaVersion === 3 && collections.has(site.collection), site.id + ' has an unknown reference collection');
      httpsUrl(site.discoveredFrom, site.id + '.discoveredFrom');
    } else {
      requireValue(Array.isArray(site.sections) && site.sections.length >= 3, site.id + ' needs a page outline');
      requireValue(site.sections[0].region === 'header' && site.sections.at(-1).region === 'footer', site.id + ' needs ordered navigation and footer entries');
    }
    if (catalog.schemaVersion >= 2) {
      requireValue(Array.isArray(site.pages) && (site.pages.length || site.collection), site.id + ' needs a page inventory');
      for (const kind of ['login', 'signup']) {
        const record = site.access?.[kind];
        requireValue(record && accessStates.has(record.status), site.id + ' needs an access status for ' + kind);
        if (record.url) httpsUrl(record.url, site.id + '.access.' + kind);
        if (record.status === 'observed') {
          requireValue(site.pages.some(page => page.id === record.pageId && page.type === kind && page.url === record.url), site.id + ' needs a matching inventory for ' + kind);
        }
      }
    }
    const pageIds = new Set();
    const destinations = new Set();
    for (const page of sitePages(site)) {
      const name = site.id + '/' + page.id;
      requireValue(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.id) && !pageIds.has(page.id), 'Invalid or duplicate page id: ' + name);
      pageIds.add(page.id);
      if (page.collection) requireValue(collections.has(page.collection), name + ' has an unknown reference collection');
      if (page.galleryMotion) {
        requireValue((page.collection ?? site.collection) === 'gsap' && Array.isArray(page.galleryMotion) &&
          page.galleryMotion.every(tag => typeof tag === 'string' && /^[\w ]+$/.test(tag)), name + ' has invalid gallery motion labels');
      }
      if (page.id !== 'primary') {
        requireValue(pageTypes.has(page.type), name + ' needs a recognized page type');
        requireValue(typeof page.title === 'string' && page.title.trim(), name + ' needs a page title');
        requireValue(typeof page.summary === 'string' && page.summary.trim(), name + ' needs a page summary');
        httpsUrl(page.discoveredFrom, name + '.discoveredFrom');
      }
      httpsUrl(page.url, name + '.url');
      const destination = httpsUrl(page.resolvedUrl ?? page.url, name + '.resolvedUrl').href.replace(/\/$/, '');
      requireValue(!destinations.has(destination), name + ' has a duplicate destination');
      destinations.add(destination);
      validateSections(page, name);
      pageCount += 1;
      sectionCount += page.sections.length;
      loginPages += Number(page.type === 'login');
      signupPages += Number(page.type === 'signup');
    }
    validatePublicReview(site, pageIds);
  }
  return { sites: domains.size, pages: pageCount, sections: sectionCount, loginPages, signupPages };
}

export function summarizeCoverage(catalog) {
  const totals = validateCatalog(catalog);
  const phases = Object.fromEntries([...reviewPhases].map(phase => [phase, { sites: 0, discovered: 0, attempted: 0, outcomes: {} }]));
  const pageTypes = {};
  let sitesWithSecondaryPages = 0;
  for (const site of catalog.sites) {
    if (site.pages?.length) sitesWithSecondaryPages++;
    for (const page of sitePages(site)) pageTypes[page.type] = (pageTypes[page.type] ?? 0) + 1;
    for (const [phase, review] of Object.entries(site.publicReview?.phases ?? {})) {
      const summary = phases[phase];
      summary.sites++;
      summary.discovered += review.discovered;
      summary.attempted += review.attempts.length;
      for (const attempt of review.attempts) {
        summary.outcomes[attempt.outcome] = (summary.outcomes[attempt.outcome] ?? 0) + 1;
      }
    }
  }
  return { ...totals, sitesWithSecondaryPages, pageTypes, phases };
}

const synonyms = {
  'call to action': 'cta',
  'customer stories': 'case studies',
  'customer story': 'case study',
  'frequently asked questions': 'faq',
  'social proof': 'testimonials',
  'feature matrix': 'comparison table',
  'above the fold': 'hero',
  'sign in': 'login',
  'log in': 'login',
  'sign up': 'signup',
  'create account': 'signup',
};

const connectorWords = new Set(['and', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

function words(value) {
  let normalized = value.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const [phrase, alias] of Object.entries(synonyms)) {
    normalized = normalized.replaceAll(phrase, alias);
  }
  return new Set(normalized.split(/\s+/).filter(word => word.length > 1).map(word => {
    if (word === 'tabbed' || word === 'tabs') return 'tab';
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    return word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
  }));
}

function exploreResults(ranked, limit, inspection) {
  if (limit === 1 || ranked.length < 2) return ranked.slice(0, limit);
  const first = ranked[0];
  const relevant = ranked.filter(result => result.score >= first.score * 0.65);
  const chosen = new Set([first]);
  const sites = new Set([first.siteId]);
  const pages = new Set([first.pageUrl]);
  const belowFold = result => result.region === 'main' && ['desktop', 'mobile'].some(viewport => {
    const height = inspection?.[viewport]?.height;
    return Number.isFinite(height) && result.layout?.[viewport]?.anchorY >= height;
  });

  function add(result) {
    if (result && chosen.size < limit) {
      chosen.add(result);
      sites.add(result.siteId);
      pages.add(result.pageUrl);
    }
  }

  if (!belowFold(first)) {
    const deeper = relevant.filter(belowFold);
    add(deeper.find(result => result.siteId !== first.siteId) ?? deeper[0]);
  }
  for (const result of relevant) {
    if (!sites.has(result.siteId)) add(result);
  }
  for (const result of relevant) {
    if (!pages.has(result.pageUrl)) add(result);
  }
  for (const result of relevant) add(result);
  return [...chosen];
}

export function searchCatalog(catalog, query, limit = 8, { page: pageFilter, site: siteFilter, collection, explore = false } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Limit must be a positive integer');
  if (collection && !collections.has(collection)) throw new Error('Unknown collection: ' + collection);
  const terms = [...words(query)].filter(term => !explore || !connectorWords.has(term));
  const results = [];
  const sites = siteFilter ? findSites(catalog, siteFilter) : catalog.sites;
  for (const site of sites) {
    for (const page of sitePages(site)) {
      const pageCollection = page.collection ?? site.collection ?? 'saaspo';
      if (collection && pageCollection !== collection) continue;
      if (pageFilter && !matchesPage(page, pageFilter)) continue;
      const galleryTerms = words((page.galleryMotion ?? []).join(' '));
      for (const section of page.sections) {
        const weights = [
          [10, words(section.type)], ...(!explore ? [[8, words(site.name)]] : []), [6, words(section.tags.join(' '))],
          [4, words(section.bestFor)],
          [4, words((section.controls ?? []).map(control => explore ? control.type + ' ' + control.label : control.label).join(' '))],
          [4, words((section.fields ?? []).map(field => field.label + ' ' + field.type).join(' '))],
          [2, words(section.observation + ' ' + section.locate)],
        ];
        if (section.region === 'main') weights.push([3, galleryTerms]);
        let score = 0;
        const matches = [];
        for (const term of terms) {
          const weight = weights.find(([, tokens]) => tokens.has(term))?.[0] ?? 0;
          if (weight) matches.push(term);
          score += weight;
        }
        if (score) {
          const result = { site: site.name, siteId: site.id, collection: pageCollection, pageId: page.id, pageType: page.type, pageUrl: page.url, ...section, score, matches };
          if (page.entryControl) result.entryControl = page.entryControl;
          if (page.galleryMotion?.length) result.galleryMotion = page.galleryMotion;
          results.push(result);
        }
      }
    }
  }
  const ranked = results.sort((a, b) => b.score - a.score || b.matches.length - a.matches.length || a.site.localeCompare(b.site));
  return explore ? exploreResults(ranked, limit, catalog.inspection) : ranked.slice(0, limit);
}

function findSites(catalog, name) {
  const key = name.trim().toLowerCase();
  const site = catalog.sites.find(site => site.id === key);
  return site ? [site] : catalog.sites.filter(site => site.name.toLowerCase() === key);
}

function matchesPage(page, filter) {
  const key = filter.trim().toLowerCase();
  if (key.startsWith('/')) {
    const path = key.replace(/\/+$/, '');
    if ([page.url, page.resolvedUrl].some(url => url && new URL(url).pathname.toLowerCase().replace(/\/+$/, '') === path)) return true;
  }
  return page.id === key || page.type === key || (words(key).size === 1 && words(key).has(page.type));
}

export function describeSite(catalog, name, { page: pageFilter, pages: listPages } = {}) {
  const [site, ...alternatives] = findSites(catalog, name);
  if (!site) throw new Error('Unknown website: ' + name);
  if (alternatives.length) throw new Error('Use a website ID: ' + [site, ...alternatives].map(match => match.id).join(', '));
  const pages = sitePages(site);
  if (listPages) {
    const lines = ['# ' + site.name, '', site.summary, '', '## Page inventory', ''];
    for (const page of pages) {
      lines.push('- `' + page.id + '` — ' + page.type + ', ' + page.sections.length + ' sections — ' + page.url);
    }
    if (site.publicReview) {
      lines.push('', '## Public page review', '');
      const labels = { primary: 'Primary page', existing: 'Established page inventory', linked: 'Links from the primary page', deeper: 'Links from secondary pages' };
      for (const [phase, record] of Object.entries(site.publicReview.phases)) {
        const usable = record.attempts.filter(attempt => ['verified', 'already-indexed'].includes(attempt.outcome));
        lines.push('- ' + labels[phase] + ' — ' + usable.length + ' indexed or confirmed, ' + record.attempts.length + ' attempted, ' + record.discovered + ' discovered');
      }
    }
    if (site.access) {
      lines.push('', '## Public account entry coverage', '');
      for (const [kind, record] of Object.entries(site.access)) {
        lines.push('- ' + kind + ' — ' + record.status + (record.url ? ' — ' + record.url : ''));
      }
    }
    return lines.join('\n');
  }
  const page = pageFilter ? pages.find(candidate => matchesPage(candidate, pageFilter)) : pages[0];
  if (!page) throw new Error('Unknown page for ' + site.name + ': ' + pageFilter + '. Use --pages to see coverage.');
  const heading = page.id === 'primary' || page.title === site.name ? site.name : site.name + ' — ' + page.title;
  const lines = ['# ' + heading, '', page.url, '', page.summary];
  if (page.sectionReview) {
    const { reviewedOn, depth } = page.sectionReview;
    const positions = ['desktopHeightPx', 'mobileHeightPx'].filter(viewport => depth[viewport])
      .map(viewport => viewport.replace('HeightPx', '') + ' page height ' + depth[viewport] + ' px');
    lines.push('', '**Live outline review** ' + reviewedOn + ' — ' + positions.join(', '));
  }
  const discoveredFrom = page.discoveredFrom ?? site.discoveredFrom;
  if (discoveredFrom) lines.push('', '**Discovery source** ' + discoveredFrom);
  if (page.galleryMotion?.length) lines.push('', '**GSAP Showcase labels for this page** ' + page.galleryMotion.join(', '));
  if (page.resolvedUrl) lines.push('', '**Resolved destination** ' + page.resolvedUrl);
  if (page.entryControl) lines.push('', '**Public entry control** ' + page.entryControl);
  for (const [index, section] of page.sections.entries()) {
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
    if (section.fields?.length) {
      lines.push('- fields — ' + section.fields.map(({ type, label, required }) => label + ' (' + type + (required ? ', required' : '') + ')').join(', '));
    }
    for (const { element, fromY, toY, properties } of section.motion ?? []) {
      lines.push('- scroll sample — ' + element + ' changed ' + properties.join(' and ') + ' between y=' + fromY + ' and y=' + toY + ' px');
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
    } else if (command === 'coverage') {
      console.log(JSON.stringify(summarizeCoverage(catalog), null, 2));
    } else if (command === 'site') {
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { page: { type: 'string' }, pages: { type: 'boolean' } } });
      console.log(describeSite(catalog, positionals.join(' '), values));
    } else if (command === 'search') {
      const { values, positionals } = parseArgs({
        args, allowPositionals: true,
        options: { page: { type: 'string' }, site: { type: 'string' }, collection: { type: 'string' }, limit: { type: 'string' }, explore: { type: 'boolean' } },
      });
      if (!positionals.length) throw new Error('Provide a section or layout brief to search');
      const limit = values.limit === undefined ? undefined : Number(values.limit);
      console.log(JSON.stringify(searchCatalog(catalog, positionals.join(' '), limit, values), null, 2));
    } else {
      throw new Error('Usage: node catalog.mjs validate | coverage | site <website> [--pages | --page type] | search <brief> [--explore] [--limit N] [--page type] [--site name] [--collection saaspo|osmo|gsap]');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
