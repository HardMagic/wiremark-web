// Verify that LIVE wiremark.net shows the WireMark wordmark, not the template name (wiremark/site#8).
//
//   node scripts/check-live-logo.mjs [base-url]     (default https://wiremark.net/)
//
// Pages: every <loc> of the live sitemap.xml, plus /404.html, read at runtime.
// Per page, headless Chromium loads the page and requires:
//   - at least one logo <img> in the header and one in the footer (no logo found = fail,
//     so a selector change cannot make the gate pass silently);
//   - each logo <img> (header, footer, offcanvas; src or alt mentions "logo") serves bytes
//     equal to the file of the same path in this checkout (run it from origin/main), and
//     that served file is the WireMark wordmark (<title>WireMark</title>, no "Synex");
//   - no "Synex" in document.title, the visible text (innerText) or any img alt.
// Cache: last-modified, age and etag of each logo are printed, so a stale CDN copy shows its age.
// Output: one line per page, then a markdown table for a site issue note.
// Exit 0 all clean, 1 any failure, 2 setup error (sitemap unreachable or no pages).

import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TIMEOUT_MS = 40000;
const base = new URL(process.argv[2] ?? 'https://wiremark.net/');
const sha = b => createHash('sha256').update(b).digest('hex');

async function sitemapUrls() {
  const sm = new URL('/sitemap.xml', base);
  const res = await fetch(sm, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${sm.href} answered ${res.status}`);
  const urls = [];
  for (const m of (await res.text()).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const u = new URL(m[1]);
    if (u.host !== base.host) throw new Error(`sitemap.xml lists ${u.href}, not on ${base.host}`);
    urls.push(u.href);
  }
  if (urls.length < 3) throw new Error(`${sm.href} lists ${urls.length} pages`);
  urls.push(new URL('/404.html', base).href);
  return urls;
}

// Each logo <img> with its zone (header, footer or offcanvas) and the page-level text checks.
const COLLECT = () => {
  const zoneOf = el => {
    if (el.closest('header')) return 'header';
    if (el.closest('footer')) return 'footer';
    if (el.closest('[class*="offcanvas"], [class*="sidebar"]')) return 'offcanvas';
    return 'other';
  };
  const logos = [...document.querySelectorAll('img')]
    .filter(img => /logo/i.test(img.getAttribute('src') || '') || /logo/i.test(img.alt || ''))
    .map(img => ({ src: img.currentSrc || img.src, alt: img.alt, zone: zoneOf(img) }));
  const alts = [...document.querySelectorAll('img[alt]')].map(i => i.alt);
  return {
    logos,
    title: document.title,
    text: document.body ? document.body.innerText : '',
    alts,
  };
};

const pages = await sitemapUrls().catch(e => { console.error(`check-live-logo: ${e.message}`); process.exit(2); });
if (!pages.length) { console.error('check-live-logo: no pages'); process.exit(2); }

const browser = await chromium.launch({ headless: true });
const rows = [];
let failed = false;

for (const url of pages) {
  const problems = [];
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  let status = 0;
  try {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: TIMEOUT_MS });
    status = resp ? resp.status() : 0;
  } catch (e) {
    problems.push(`load failed: ${e.message.split('\n')[0]}`);
  }
  // GitHub Pages serves /404.html directly with 200 (it returns 404 only for unknown paths).
  if (status !== 200) problems.push(`status ${status}, want 200`);

  const got = await page.evaluate(COLLECT).catch(e => { problems.push(`evaluate: ${e.message}`); return null; });
  const cache = new Map();
  let headerN = 0, footerN = 0;
  if (got) {
    if (/synex/i.test(got.title)) problems.push('Synex in document.title');
    if (/synex/i.test(got.text)) problems.push('Synex in visible text');
    if (got.alts.some(a => /synex/i.test(a))) problems.push('Synex in an img alt');
    for (const logo of got.logos) {
      if (logo.zone === 'header') headerN++;
      if (logo.zone === 'footer') footerN++;
      const u = new URL(logo.src);
      const local = join(ROOT, decodeURIComponent(u.pathname));
      const name = u.pathname;
      if (!existsSync(local)) { problems.push(`${name}: not in this checkout`); continue; }
      const r = await page.request.get(u.href, { timeout: TIMEOUT_MS }).catch(() => null);
      if (!r || r.status() !== 200) { problems.push(`${name}: served ${r ? r.status() : 'no response'}`); continue; }
      const body = await r.body();
      const h = r.headers();
      cache.set(name.split('/').pop(), `age=${h['age'] ?? '-'} last-modified=${h['last-modified'] ?? '-'} etag=${h['etag'] ?? '-'}`);
      if (sha(body) !== sha(readFileSync(local))) problems.push(`${name}: served bytes differ from main (old copy?)`);
      if (!body.toString('utf8').includes('<title>WireMark</title>')) problems.push(`${name}: not the WireMark wordmark`);
      if (/synex/i.test(body.toString('utf8'))) problems.push(`${name}: Synex inside the served file`);
    }
    if (headerN === 0) problems.push('no logo <img> found in the header');
    if (footerN === 0) problems.push('no logo <img> found in the footer');
  }
  await ctx.close();

  const ok = problems.length === 0;
  if (!ok) failed = true;
  const label = new URL(url).pathname;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label} logos=${got ? got.logos.length : 0} header=${headerN} footer=${footerN} synex=${got ? (/synex/i.test(got.text) ? 'yes' : 'no') : '?'}${problems.length ? ' :: ' + problems.join(' | ') : ''}`);
  rows.push({ label, ok, logos: got ? got.logos.length : 0, header: headerN, footer: footerN, cache: [...cache].map(([f, v]) => `${f}: ${v}`).join('; ') || '-', problems });
}

await browser.close();

console.log('\n| page | logo | header/footer logos | Synex absent | served logo cache |');
console.log('|---|---|---|---|---|');
for (const r of rows) {
  const synexAbsent = !r.problems.some(p => /synex/i.test(p));
  console.log(`| ${r.label} | ${r.ok ? 'ok' : 'FAIL'} | ${r.header}/${r.footer} | ${synexAbsent ? 'yes' : 'NO'} | ${r.cache} |`);
}
console.log(failed ? '\nLIVE LOGO CHECK FAILED' : `\nLIVE LOGO CHECK CLEAN: ${rows.length} pages show the WireMark wordmark`);
process.exit(failed ? 1 : 0);
