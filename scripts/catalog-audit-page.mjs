/** Read rendered landmarks, layout, controls and outgoing UI links in Chromium. */
export async function observePage({ scroll, collectLinks, accountEntry }) {
  const compact = (value, limit = 96) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
  const name = element => compact(element.getAttribute('aria-label') || element.innerText || element.getAttribute('title') || element.getAttribute('alt'));
  const pageBox = element => {
    const rect = element.getBoundingClientRect();
    return { x: Math.round(rect.left + scrollX), y: Math.round(rect.top + scrollY), width: Math.round(rect.width), height: Math.round(rect.height) };
  };
  const shown = element => {
    const box = element.getBoundingClientRect();
    return box.width > 2 && box.height > 2 && box.right > 0 && box.left < innerWidth && getComputedStyle(element).visibility === 'visible' &&
      !element.closest('[hidden],[inert],[aria-hidden="true"],[role="dialog"]');
  };
  const headingSelector = 'h1,h2,h3,h4,[role="heading"]';
  const controlSelector = 'button,a[href],summary,input:not([type="hidden"]),textarea,select,[role="tab"],[role="switch"]';
  const include = selector => [...document.querySelectorAll(selector)].filter(shown);
  const main = document.querySelector('main,[role="main"]') || document.body;
  const scrollLandmarks = new Map();
  const documentHeight = () => document.scrollingElement.scrollHeight;
  const advance = y => new Promise(resolve => {
    scrollTo({ top: y, behavior: 'instant' });
    const timer = setTimeout(resolve, 48);
    requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
  });

  if (scroll) {
    const travel = Math.max(0, documentHeight() - innerHeight);
    const stops = Math.max(1, Math.min(18, Math.ceil(travel / innerHeight)));
    for (let step = 1; step <= stops; step++) {
      await advance(Math.round(travel * step / stops));
      for (const heading of main.querySelectorAll('h1,h2,[role="heading"][aria-level="2"]')) {
        if (heading.closest('nav,header,footer,aside,article') || !shown(heading)) continue;
        const box = heading.getBoundingClientRect();
        if (box.top >= innerHeight || box.bottom <= 0) continue;
        const locate = name(heading);
        if (!locate || scrollLandmarks.has(locate)) continue;
        const region = heading.closest('section,[role="region"]') || heading.parentElement;
        const scope = [...region.querySelectorAll('img,video,canvas,picture,iframe')].filter(shown);
        scrollLandmarks.set(locate, {
          region: 'main', locate, anchor: heading.id || undefined,
          layout: { anchorY: Math.max(0, pageBox(heading).y), wrapperWidthPx: pageBox(region).width },
          controls: [], fields: [], headings: [], media: [...new Set(scope.map(element => element.tagName.toLowerCase()))],
        });
      }
    }
    if (documentHeight() > travel + innerHeight * 1.25) await advance(documentHeight());
    await advance(0);
  }

  const title = compact(document.title, 110);
  const bodyLead = compact(document.body.innerText, 550);
  const blocked = /^(just a moment|one moment, please|attention required|access denied|request blocked)|verify (?:you are|that you are) (?:a )?human|sorry, you have been blocked/i.test(title + ' ' + bodyLead);
  const unavailable = /^(404|page not found|not found|account suspended|domain for sale)\b/i.test(title) ||
    /this domain (?:is |may be )?for sale|parked domain/i.test(bodyLead);
  if (blocked || unavailable) return { title, blocked, unavailable, sections: [], links: [] };

  const header = include('header,[role="banner"],nav,[role="navigation"]').find(element => {
    const box = pageBox(element);
    return box.y < 270 && box.height < 500 && element.querySelector(controlSelector) && !element.closest('footer');
  });
  const footer = include('footer,[role="contentinfo"]').findLast(element => element.querySelector(controlSelector));
  const inside = element => !header?.contains(element) && !footer?.contains(element) && !element.closest('aside');
  const labels = [...main.querySelectorAll(headingSelector)].filter(element => inside(element) && shown(element))
    .map(element => ({ element, label: name(element), ...pageBox(element) }))
    .filter(heading => heading.label && heading.label.length > 1 && !/^skip to content|privacy preferences$/i.test(heading.label));
  const byY = (a, b) => a.y - b.y || a.x - b.x;
  labels.sort(byY);
  const rows = [];

  function add(element, label, region = 'main') {
    const box = pageBox(element);
    if (region === 'main' && rows.some(row => row.element === element || Math.abs(row.y - box.y) < 52 && row.label === label)) return;
    rows.push({ element, label, region, ...box });
  }

  const containers = [...main.querySelectorAll('section,article,fieldset,form,[role="region"],[data-section],[data-section-id]')]
    .filter(element => inside(element) && shown(element))
    .filter(element => {
      const box = pageBox(element);
      return box.width >= innerWidth * .48 && box.height >= 150;
    });

  for (const heading of labels) {
    const { element, label, y } = heading;
    const level = Number(element.getAttribute('aria-level') || element.tagName[1]) || 2;
    if (level > 2) continue;
    if (rows.some(row => Math.abs(row.y - y) < 77 && row.label === label)) continue;
    const siblings = labels.filter(other => {
      return other !== heading && Math.abs(other.y - y) < 45 && Math.abs(other.x - heading.x) >= 135;
    });
    // Cards with headings in one row belong to their existing parent section.
    if (level === 2 && siblings.length >= 2 && rows.length && !element.closest('article')) continue;
    add(element, label);
  }

  for (const container of containers) {
    const box = pageBox(container);
    const descendants = rows.filter(row => container.contains(row.element));
    if (descendants.length || rows.some(row => Math.abs(box.y - row.y) < 105)) continue;
    const heading = labels.find(part => container.contains(part.element));
    const media = container.querySelector('canvas,video,figure,img,iframe');
    const body = compact(container.innerText, 75);
    const label = name(container) && compact(container.getAttribute('aria-label')) || heading?.label || body ||
      (media ? (media.matches('canvas') ? 'Canvas scene' : media.matches('video') ? 'Video section' : 'Visual section') : '');
    if (label && (heading || body.length >= 25 || media || container.querySelector(controlSelector))) add(container, label);
  }

  if (rows.length < 3 && labels.length >= 3) {
    for (const heading of labels) {
      if (!rows.some(row => Math.abs(row.y - heading.y) < 125) && heading.height > 12) add(heading.element, heading.label);
    }
  }
  const authFields = accountEntry ? [...main.querySelectorAll('input[type="email"],input[type="password"],input[autocomplete*="password"]')].filter(shown) : [];
  if (authFields.length && !rows.some(row => row.element.matches('form') && row.element.contains(authFields[0]))) {
    const form = authFields[0].closest('form,[role="form"]');
    if (form && !rows.some(row => form.contains(row.element))) {
      add(form, 'Account form');
    }
  }

  if (!rows.length) {
    const feature = [...main.querySelectorAll('canvas,video,figure,iframe,svg,main>img')]
      .find(element => shown(element) && pageBox(element).width >= innerWidth * .4 && pageBox(element).height > 140);
    if (feature) add(feature.closest('figure') || feature, name(feature) || 'Visual stage');
    else if (labels.length) add(labels[0].element, labels[0].label);
    else if (bodyLead.length > 45 && (main.querySelector(controlSelector) || main.querySelector('p,strong,img'))) add(main, title || 'Main content');
  }

  rows.sort(byY);
  if (header) rows.unshift({ element: header, label: 'Site navigation', region: 'header', ...pageBox(header) });
  if (footer) rows.push({ element: footer, label: 'Site footer', region: 'footer', ...pageBox(footer) });
  const sections = rows.map((row, index) => {
    const next = rows[index + 1];
    const bottom = Math.max(row.y + 100, next?.y ?? documentHeight());
    const measurable = [row.element, ...Array.from((function* () {
      let parent = row.element.parentElement;
      while (parent && parent !== document.body && parent !== main) {
        yield parent;
        parent = parent.parentElement;
      }
    })())];
    const block = row.region === 'main' ? measurable.findLast(element => {
      const box = pageBox(element);
      return box.width >= innerWidth * .4 && box.height >= 105 && row.y - box.y <= 280 && box.y + box.height < bottom + 230;
    }) ?? row.element : row.element;
    const scoped = (element) => {
      const y = pageBox(element).y;
      return row.region !== 'main' || y >= row.y - 155 && y < bottom;
    };
    const local = selector => [...block.querySelectorAll(selector)].filter(element => shown(element) && scoped(element));
    // A heading can sit in its own wrapper with the rest of the section beside it.
    const surrounding = row.region === 'main' ? block.parentElement?.querySelectorAll(controlSelector + ',figure,img,video,canvas,iframe') : [];
    const insideBand = Array.from(surrounding ?? []).filter(element => shown(element) && scoped(element) && !header?.contains(element) && !footer?.contains(element));
    const candidates = [...new Set([...local(controlSelector), ...insideBand.filter(element => element.matches(controlSelector))])];
    const controls = [];
    const fields = [];
    for (const element of candidates) {
      const label = name(element);
      if (element.matches('input,textarea,select')) {
        const field = compact(element.labels?.[0]?.innerText || element.getAttribute('aria-label') || element.getAttribute('placeholder') || element.name);
        if (field) fields.push({ label: field, type: element.type || element.tagName.toLowerCase(), required: !!element.required || element.getAttribute('aria-required') === 'true' });
      } else if (label) {
        controls.push({ label, type: element.getAttribute('role') || (element.matches('a') ? 'link' : element.tagName.toLowerCase()) });
      }
    }
    const media = [
      ...(row.element.matches('canvas,video,iframe,img') ? [row.element] : []),
      ...local('img,picture,video,canvas,iframe,table,form'),
      ...insideBand.filter(element => element.matches('img,video,canvas,iframe')),
    ];
    const layout = { anchorY: Math.max(row.y, 0), wrapperWidthPx: pageBox(block).width };
    if (row.region === 'main') {
      for (const group of [block, ...local('ul,div,section').slice(0, 36)]) {
        if (group.children.length < 2 || group.children.length > 28) continue;
        const style = getComputedStyle(group);
        if (!style.display.includes('grid') && !(style.display.includes('flex') && style.flexDirection === 'row')) continue;
        const children = [...group.children].filter(element => shown(element) && pageBox(element).height >= 65 && pageBox(element).width >= 65);
        if (children.length < 2) continue;
        const boxes = children.map(pageBox).sort(byY);
        const count = new Set(boxes.filter(box => Math.abs(box.y - boxes[0].y) < 22).map(box => Math.round(box.x / 18))).size;
        if (count >= 2 && count <= 8 && count > (layout.innerColumns ?? 0)) {
          layout.innerColumns = count;
          layout.innerDisplay = style.display;
        }
      }
    }
    return {
      region: row.region, locate: row.label, anchor: row.element.id || undefined, layout, controls, fields,
      headings: [...new Set(labels.filter(item => item.element !== row.element && item.y >= row.y && item.y < bottom).map(item => item.label))].slice(0, 12),
      media: [...new Set(media.map(element => element.tagName.toLowerCase()))],
    };
  });
  for (const region of scrollLandmarks.values()) {
    if (!sections.some(section => section.locate === region.locate)) sections.push(region);
  }
  const order = { header: 0, main: 1, footer: 2 };
  sections.sort((a, b) => order[a.region] - order[b.region] || a.layout.anchorY - b.layout.anchorY);
  const links = collectLinks ? [...document.querySelectorAll('a[href]')].flatMap(element => {
    const navigation = element.closest('nav,header,footer,[role="navigation"],[role="banner"],[role="contentinfo"]');
    const label = name(element);
    if ((!navigation && !shown(element)) || !label) return [];
    return [{ url: element.href, label, navigation: Boolean(navigation) }];
  }) : [];

  return { title, height: documentHeight(), sections, links };
}
