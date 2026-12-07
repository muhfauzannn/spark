import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { observePage } from '../scripts/catalog-audit-page.mjs';
import { canonicalPageType, classifyAccount, mergeObservation } from '../scripts/catalog-audit-records.mjs';

test('a page review adds below-fold landmarks and keeps forms and links in their regions', async t => {
  const browser = await chromium.launch({ channel: process.env.SPARK_BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.setContent(`
    <header><nav><a href="https://spark.example/about">About</a></nav></header>
    <main>
      <section style="height: 920px"><h1>Project study</h1></section>
      <section style="min-height: 320px"><h2>Project results</h2>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:25px">
          <article style="height: 160px"><h3>Speed</h3></article>
          <article style="height: 160px"><h3>Reach</h3></article>
          <article style="height: 160px"><h3>Growth</h3></article>
        </div>
        <button>View outcome</button>
      </section>
      <section style="height: 370px" aria-label="Launch video"><video width="620" height="260"></video></section>
      <section id="conditional" style="height: 500px"></section>
    </main>
    <footer><a href="https://spark.example/contact">Contact</a></footer>
    <script>
      const slot = document.querySelector('#conditional');
      addEventListener('scroll', () => {
        slot.innerHTML = scrollY > 900 ? '<h2>Scroll-only project gallery</h2>' : '';
      });
    </script>
  `);
  const desktop = await page.evaluate(observePage, { scroll: true, collectLinks: true, accountEntry: false });
  const evidence = { target: { type: 'case-study' }, desktop };
  const sections = mergeObservation([], evidence, 'case-study');
  assert.equal(sections[0].region, 'header');
  assert.equal(sections.at(-1).region, 'footer');
  const results = sections.find(section => section.locate === 'Project results');
  assert.ok(results.layout.desktop.anchorY > 900);
  assert.equal(results.layout.desktop.innerColumns, 3);
  assert.deepEqual(results.elements.headings, ['Speed', 'Reach', 'Growth']);
  assert.ok(results.controls.some(control => control.label === 'View outcome'));
  assert.ok(sections.some(section => section.locate === 'Launch video' && section.elements.media.includes('video')));
  assert.ok(sections.some(section => section.locate === 'Scroll-only project gallery'));
  assert.ok(desktop.links.some(link => link.url.endsWith('/contact') && link.navigation));
  assert.deepEqual(mergeObservation(sections, evidence, 'case-study'), sections);
});

test('a signup link on a rendered login page does not make that page an observed registration form', () => {
  const evidence = {
    desktop: { sections: [{
      region: 'main', locate: 'Welcome back',
      controls: [{ type: 'button', label: 'Continue with Google' }, { type: 'link', label: 'Create an account' }],
      fields: [{ label: 'Email', type: 'email' }],
    }] },
  };
  assert.equal(classifyAccount(evidence, 'login'), true);
  assert.equal(classifyAccount(evidence, 'signup'), false);
});

test('a product term in a case-study slug does not override the page type', () => {
  assert.equal(canonicalPageType('https://spark.example/en/case-studies/product-platform', 'product'), 'case-study');
  assert.equal(canonicalPageType('https://spark.example/services', 'services'), 'services');
});
