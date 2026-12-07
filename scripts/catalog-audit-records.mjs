import { rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function atomicWrite(url, value) {
  const path = fileURLToPath(url);
  const temporary = path + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n');
  await rename(temporary, path);
}

export function normalizeDestination(value) {
  const url = new URL(value);
  return url.hostname.toLowerCase().replace(/^www\./, '') + '/' + url.pathname.slice(1).replace(/\/+$/, '') + url.search;
}

export const slug = value => value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 85).replace(/^-+|-+$/g, '');

export function canonicalPageType(url, fallback) {
  if (fallback === 'signup' || fallback === 'login') return fallback;
  const destination = new URL(url);
  if (fallback === 'docs' && /^(docs|developer|developers)\./.test(destination.hostname)) return 'docs';
  const path = destination.pathname.toLowerCase().split('/').filter(Boolean);
  if (/^(en|fr|de|es|ja|ko|zh|id)(-[a-z]{2})?$/.test(path[0] ?? '')) path.shift();
  const [root, child] = path;
  if (['case-studies', 'case-study', 'customer-stories', 'customers'].includes(root)) return child ? 'case-study' : 'customers';
  if (['portfolio', 'work', 'projects', 'project'].includes(root)) return child ? 'case-study' : 'work';
  if (['blog', 'insights', 'journal', 'news', 'newsroom'].includes(root)) return child ? 'article' : 'blog';
  if (['products', 'product', 'solutions', 'features', 'games'].includes(root)) return 'product';
  if (['whitepapers', 'resources', 'guides', 'templates'].includes(root)) return 'resources';
  return fallback;
}

const sectionPatterns = [
  [/\b(pricing|billing|plans? and prices|compare plans)\b/i, 'Pricing', 'Presenting plans, tiers or billing choices', ['pricing', 'comparison']],
  [/\b(faq|frequently asked|questions answered)\b/i, 'FAQ', 'Answering common questions about the page topic', ['questions', 'disclosure']],
  [/\b(testimonials?|customer reviews|what .* say|trusted by)\b/i, 'Testimonials', 'Placing quotes, client names or other evidence near related content', ['social proof', 'testimonials']],
  [/\b(our work|selected work|featured work|projects|portfolio|case studies)\b/i, 'Work gallery', 'Showing multiple projects and their supporting visuals', ['work', 'portfolio', 'gallery']],
  [/\b(integrations?|partners|extensions?)\b/i, 'Integrations', 'Presenting tools, partners or product connections', ['integrations', 'extensions']],
  [/\b(get started|contact us|book a demo|ready to|let.s talk|next project)\b/i, 'Call to action', 'Giving a reader a clear next action', ['cta', 'action']],
  [/\b(features|benefits|how it works|what we do|solutions|capabilities)\b/i, 'Feature overview', 'Explaining capabilities and the jobs they support', ['features', 'workflow']],
  [/\b(our team|about us|team|founders|leadership|our story)\b/i, 'Team or story', 'Introducing people or the background of a project', ['about', 'team']],
  [/\b(responsibilities|qualifications|requirements|what you.ll do|how to apply)\b/i, 'Role detail', 'Presenting information a candidate needs to apply', ['careers', 'requirements']],
  [/\b(contents|on this page)\b/i, 'Contents', 'Helping readers navigate a long page', ['navigation', 'contents']],
];

function classify(row, type, first) {
  if (row.region === 'header') return ['Navigation', 'Grouping primary destinations and actions', ['navigation', 'header']];
  if (row.region === 'footer') return ['Footer', 'Grouping secondary links and credits', ['navigation', 'footer']];
  if (row.fields.some(field => /password|email/.test(field.type)) && ['signup', 'login'].includes(type)) {
    return type === 'login'
      ? ['Sign-in form', 'Presenting email or password entry and related account options', ['login', 'form', 'authentication']]
      : ['Account creation form', 'Collecting account details in a focused entry screen', ['signup', 'form', 'authentication']];
  }
  const match = sectionPatterns.find(([pattern]) => pattern.test(row.locate));
  if (first && Math.min(...Object.values(row.layout).map(layout => layout.anchorY)) < 560 &&
      ['landing', 'showcase', 'product', 'case-study', 'about', 'services', 'work'].includes(type)) {
    return ['Hero', 'Introducing the page topic and its first visible action or image', ['hero', 'intro', ...(match?.[3] ?? [])]];
  }
  if (match) return match.slice(1);
  if (row.fields.length) return ['Form', 'Collecting information with visible labels and controls', ['form', type]];
  if (row.media.includes('video') || row.media.includes('canvas')) return ['Media section', 'Framing an embedded video or visual scene', ['media', 'visual', type]];
  if (Object.values(row.layout).some(layout => layout.innerColumns > 1)) return ['Content grid', 'Arranging related content in measured columns', ['grid', 'layout', type]];
  if (row.headings.length) return ['Content group', 'Grouping related items under a shared heading', ['content', type]];
  return ['Editorial section', 'Presenting a distinct topic within the page', ['editorial', type]];
}

export function cleanLabel(value) {
  const words = value.trim().split(/\s+/);
  if (words.length < 4) return value;
  for (let width = 1; width <= words.length / 2; width++) {
    if (words.length % width === 0 && words.every((word, index) => word.toLowerCase() === words[index % width].toLowerCase())) {
      return words.slice(0, width).join(' ');
    }
  }
  return value;
}

const fold = value => cleanLabel(value).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const identity = row => row.region === 'main' ? fold(row.locate) : row.region;
const list = (items, limit) => [...new Set(items)].slice(0, limit);
const uniqueItems = (items, limit = 18) => [...new Map(items.map(item => [item.type + ':' + item.label.toLowerCase(), item])).values()].slice(0, limit);
const position = row => row.layout.desktop?.anchorY ?? row.layout.mobile?.anchorY ?? 0;

function observed(evidence) {
  const entries = [];
  for (const viewport of ['desktop', 'mobile']) {
    for (const section of evidence[viewport]?.sections ?? []) {
      if (section.region === 'main' && /^account form$/i.test(section.locate) && !['signup', 'login'].includes(evidence.target.type)) continue;
      const key = identity(section);
      const match = entries.find(row => identity(row) === key && (!row.layout[viewport] || Math.abs(position(row) - section.layout.anchorY) < 100));
      if (match) {
        match.layout[viewport] ??= section.layout;
        match.controls.push(...section.controls);
        match.fields.push(...section.fields);
        match.headings.push(...section.headings);
        match.media.push(...section.media);
      } else {
        entries.push({ ...section, layout: { [viewport]: section.layout }, controls: [...section.controls], fields: [...section.fields], headings: [...section.headings], media: [...section.media] });
      }
    }
  }
  return entries;
}

function toSection(row, type, first) {
  const [kind, use, tags] = classify(row, type, first);
  const controls = uniqueItems(row.controls);
  const fields = uniqueItems(row.fields, 16);
  const media = list(row.media, 12);
  const headings = list(row.headings.map(cleanLabel), 12);
  const notes = [];
  if (headings.length) notes.push(`Groups ${headings.length} supporting headings or labels`);
  if (fields.length) notes.push(`Shows ${fields.length} form fields`);
  if (controls.length) notes.push(`Exposes ${controls.length} recorded controls`);
  if (media.length) notes.push('Contains ' + media.join(', '));
  if (Object.values(row.layout).some(layout => layout.innerColumns > 1)) notes.push('A rendered group arranges content in columns');
  if (row.anchor) notes.push('The landmark has a page anchor');
  if (!notes.length) notes.push(`The visible landmark starts around y=${position(row)} px in the inspected viewport`);
  return {
    region: row.region, type: kind, locate: cleanLabel(row.locate), observation: notes.join('. ') + '.', bestFor: use,
    tags: list([...tags, ...media, ...(controls.some(control => control.type === 'tab') ? ['tabs'] : []), ...(controls.some(control => control.type === 'summary') ? ['disclosure', 'accordion'] : [])], 15),
    layout: row.layout,
    ...(headings.length || media.length ? { elements: { ...(headings.length ? { headings } : {}), ...(media.length ? { media } : {}) } } : {}),
    ...(controls.length ? { controls } : {}),
    ...(fields.length ? { fields } : {}),
  };
}

export function mergeObservation(previous, evidence, type) {
  const merged = previous.map(section => ({ ...section }));
  let first = true;
  for (const row of observed(evidence)) {
    const newSection = toSection(row, type, first);
    if (row.region === 'main') first = false;
    const normalized = identity(row);
    const exact = merged.find(section => identity(section) === normalized);
    const prefix = !exact && row.region === 'main' && normalized.length > 24 ? merged.find(section => {
      const name = identity(section);
      return section.region === 'main' && name.length > 24 && (name.startsWith(normalized) || normalized.startsWith(name)) &&
        Math.abs(position(section) - position(row)) < 400;
    }) : undefined;
    const match = exact || prefix;
    if (!match) {
      if (merged.some(section => section.locate === newSection.locate)) newSection.locate += ' · ' + row.region;
      merged.push(newSection);
      continue;
    }
    match.layout = { ...match.layout, ...newSection.layout };
    if (newSection.controls) match.controls = uniqueItems([...(match.controls ?? []), ...newSection.controls]);
    if (newSection.fields) match.fields = uniqueItems([...(match.fields ?? []), ...newSection.fields], 16);
    if (newSection.elements) {
      match.elements = { ...match.elements };
      for (const [key, values] of Object.entries(newSection.elements)) match.elements[key] = list([...(match.elements[key] ?? []), ...values], 12);
    }
  }
  const rank = { header: 0, main: 1, footer: 2 };
  return merged.sort((a, b) => rank[a.region] - rank[b.region] || position(a) - position(b));
}

export function classifyAccount(evidence, kind) {
  const sections = evidence.desktop.sections.filter(section => section.region === 'main');
  const heading = sections.map(section => section.locate).join(' ');
  const controls = sections.flatMap(section => section.controls);
  const fields = sections.flatMap(section => section.fields);
  const patterns = {
    signup: /\b(sign[ -]?up|create (?:your |an )?account|register|claim .+\/you)\b/i,
    login: /\b(log[ -]?in|sign[ -]?in|welcome back)\b/i,
  };
  const accountField = fields.some(field => /email|password/.test(field.type + ' ' + field.label.toLowerCase()));
  const provider = controls.some(control => /(?:^continue with|\b(?:sign|log)[ -]?in with) (?:google|apple|microsoft|github|gitlab|sso)|^(?:github|gitlab) cloud$/i.test(control.label));
  const hasEntryControl = accountField || provider || controls.some(control => control.type !== 'link' &&
    /continue|google|microsoft|github|sso|passkey|register|log[ -]?in|sign[ -]?(?:up|in)/i.test(control.label));
  if (hasEntryControl && patterns[kind].test(heading)) return true;
  const opposite = kind === 'login' ? 'signup' : 'login';
  if (!hasEntryControl || patterns[opposite].test(heading)) return false;
  if (controls.some(control => control.type !== 'link' && patterns[kind].test(control.label))) return true;
  const path = evidence.resolved ? new URL(evidence.resolved).pathname.replaceAll(/[/_-]+/g, ' ') : '';
  return (accountField || provider) && patterns[kind].test(path);
}
