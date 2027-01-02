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
// The whole page, byte for byte: HTML has too many spellings to list what is
// forbidden. A change to the page is a change here, read by a person.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Return to the Wiremark Design app</title>
</head>
<body>
<h1>Return to the Wiremark Design app</h1>
<p>This address opens the app on a phone that has it. There is nothing to do on this page: close it.</p>
</body>
</html>
`;

export function violations(links, page, others) {
  const found = [];
  try {
    assert.deepStrictEqual(JSON.parse(links), LINKS);
  } catch {
    found.push('assetlinks.json must name only our package and our release key');
  }
  // Nothing runs, loads or redirects, and no referrer leaves: see PAGE.
  if (page !== PAGE) found.push('return page: differs from the expected page');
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
    'a second referrer': [links, page.replace('<title>', '<meta name="referrer" content="unsafe-url"><title>'), []],
    'a commented-out policy': [links, page.replace(/<meta http-equiv[^>]*>/, '<!-- $& -->')
      .replace('<body>', '<body/onload="x()">'), []],
    'an unquoted refresh': [links, page.replace('<title>', "<meta http-equiv=refresh content='0;url=//x.example'><title>"), []],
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
