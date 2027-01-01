// The Design app's sign-in comes back through wiremark.net (wiremark/ops#68).
// A link file that names another key, or a return page that runs anything,
// would let someone else take a person's sign-in. This holds both.
//
//   node scripts/check-design-return.mjs SITE_DIR      check a built site
//   node scripts/check-design-return.mjs --self-test   each rule still trips
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';

// The release signing certificate: the pin of wiremark/designmobile
// ci/android-sign.yml. Never a debug or test key.
const FINGERPRINT = 'F8:DA:7C:5D:75:59:56:3E:92:6A:B1:04:37:11:D7:74:4A:39:E3:08:A4:F3:DA:3D:D6:69:6A:ED:79:AB:89:87';
const LINKS = [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app',
    package_name: 'net.wiremark.designmobile',
    sha256_cert_fingerprints: [FINGERPRINT],
  },
}];
const CSP = "default-src 'none'; base-uri 'none'; form-action 'none'";

export function violations(links, page, others) {
  const found = [];
  try {
    assert.deepStrictEqual(JSON.parse(links), LINKS);
  } catch {
    found.push('assetlinks.json must name only our package and our release key');
  }
  // Only these elements: anything that runs or loads is another element.
  const tags = [...page.matchAll(/<\/?\s*([a-z][a-z0-9-]*)/gi)].map((m) => m[1].toLowerCase());
  const allowed = new Set(['html', 'head', 'meta', 'title', 'body', 'h1', 'p']);
  for (const tag of tags) if (!allowed.has(tag)) found.push('return page: element <' + tag + '> is not allowed');
  if (/\s(on[a-z]+|href|src|style|content\s*=\s*"\d+\s*;\s*url)\s*=/i.test(page) || /http-equiv\s*=\s*"refresh"/i.test(page)) {
    found.push('return page: no handler, link, source, style or refresh');
  }
  if (!page.includes('<meta http-equiv="Content-Security-Policy" content="' + CSP + '">')) found.push('return page: content security policy');
  if (!page.includes('<meta name="referrer" content="no-referrer">')) found.push('return page: no-referrer');
  // A service worker on this origin would see the address the page is opened with.
  if (others.some((text) => /serviceWorker/.test(text))) found.push('no service worker on this site');
  return found;
}

function scripts(dir) {
  return fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(js|html)$/.test(f))
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
}

function read(dir) {
  return [
    fs.readFileSync(path.join(dir, '.well-known/assetlinks.json'), 'utf8'),
    fs.readFileSync(path.join(dir, 'design-return.html'), 'utf8'),
    scripts(dir),
  ];
}

if (process.argv[2] === '--self-test') {
  const [links, page] = read('.');
  assert.deepStrictEqual(violations(links, page, []), []);
  const bad = {
    'a second key': [links.replace(FINGERPRINT, FINGERPRINT + '", "' + FINGERPRINT.replace(/^../, '00')), page, []],
    'another package': [links.replace('net.wiremark.designmobile', 'net.wiremark.other'), page, []],
    'a script': [links, page.replace('</body>', '<script></script></body>'), []],
    'an image': [links, page.replace('</body>', '<img></body>'), []],
    'a handler': [links, page.replace('<body>', '<body onload="x()">'), []],
    'a refresh': [links, page.replace('<meta charset="utf-8">', '<meta http-equiv="refresh" content="0">'), []],
    'no policy': [links, page.replace(CSP, "default-src *"), []],
    'a referrer': [links, page.replace('no-referrer', 'origin'), []],
    'a service worker': [links, page, ['navigator.serviceWorker.register("/w.js")']],
  };
  for (const [what, args] of Object.entries(bad)) {
    assert.notDeepStrictEqual(violations(...args), [], 'accepted ' + what);
    console.log('ok    rejects ' + what);
  }
} else {
  const found = violations(...read(process.argv[2]));
  for (const line of found) console.log('FAIL  ' + line);
  if (found.length) process.exit(1);
  console.log('ok    link file and return page');
}
