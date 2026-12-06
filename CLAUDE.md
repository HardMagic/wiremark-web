# wiremark/site

_Last verified: 2026-12-06._

Static marketing site for WireMark at wiremark.net (GitHub Pages). It is the only public Wiremark surface and shows features only.
Product: WireMark. Unit: Wiremark (commander cmd-wiremark; roadmap wiremark/ops#6).

Fleet standards and the ownership statement: `~/.claude/CLAUDE.md`.

## Build and gates
- Build: `sh scripts/build-site.sh _site` copies an allow-list into `_site/` (`*.html`, `assets/`, `CNAME`, `robots.txt`, `sitemap.xml`, `.nojekyll`; `.map` files are deleted). A new top-level site file must be added to that script.
- `npm test` is a stub that exits 1. There is no unit suite; the gates below are the checks.
- Gates in GitLab preflight (`.gitlab-ci.yml`): `public-surface` runs `check-public-surface.mjs --self-test`, `check-tls.mjs --self-test`, the build, then `check-public-surface.mjs _site`. `hero-idle` runs `check-hero-idle.mjs _site` on index-2 and index-3 with the Playwright image pinned in the file; bump the `playwright` package and that image together.
- Pipeline: `.gitlab-ci.yml` includes `DroidOpsInc/launch-sequence` `pipelines/static-site.yml` at `ref: main`, which adds lint, sms-brand-gate, commit-metadata-lint, hold-ship, planner-owned-tests, commit-route, license-source, pages and mirror.
- The `pages` job deploys only from the protected `demo` branch, so it does nothing on `main`. `mirror` pushes nothing (`GITHUB_MIRROR_EXTERNAL=true`).

## Deploy
- Merge to `main` is the deploy. The site is mirrored to GitHub `HardMagic/wiremark-web` outside this pipeline, and `.github/workflows/pages.yml` builds `_site`, runs the public-surface gate and deploys GitHub Pages.
- After each deploy the same workflow runs `scripts/pages-https.sh`, `check-tls.mjs --min-days 14`, `check-public-surface.mjs --live` and `check-live-logo.mjs https://wiremark.net/`. An hourly run repeats the TLS and live checks without redeploying.
- No Argo CD application and no namespace: `orbital.yaml` has `delivery.live: none`.

## Layout and traps
- `dist/` is gitignored, but `dist/visual-sitemap/` is tracked. After regenerating it, run `git add -f dist/visual-sitemap/`.
- `sitemap.xml` lists 15 pages, `404.html` excluded on purpose. index-2 to index-5 are real hero variants. To add, rename or remove a page, use `.claude/skills/regenerate-sitemap/SKILL.md`.
- `assets/js/idle-motion.js` loads right after `main.js` on every page; a new page that loads `main.js` loads it too. Read `PACKAGES.md` before touching `assets/` or vendored packages.
- Every public-surface rule has a fixture in `tests/public-surface/`; a new rule needs one.
- Stale comments: the headers of `orbital.yaml` and `.gitlab-ci.yml` say there is no build step and the root is served. Both are wrong: CI builds `_site`.
- Names: `package.json` and `README.md` say `wiremark-web`, the GitHub name. The GitLab project is `wiremark/site`.

## Decisions that bind it
- wiremark/ops#21: features only. No sign-in form, password field, price, customer name or logo, internal hostname, or other `*.wiremark.net` link. Every `app.wiremark.net` link has `<small class="wm-private-note">Needs our private network (Ziti)</small>` nearby. Apps stay on Ziti.
- wiremark/ops#20: no Cloudflare `/cdn-cgi/` rewrite. wiremark/ops#23: certificate and TLS checks.
- wiremark/ops#6: no Python in this repo; the Font Awesome subset is regenerated with C tools (`PACKAGES.md`).
- launch-sequence ADR 0016: `lifecycle: static` (maintained, not migrating). ADR 0004 (proposed; lint advisory): commit-metadata trailers (`Refs`, `Intent`, `Schema`, `Lane`, `Test-Scope`).
- wiremark/site#8: every served logo must equal this commit's wordmark file, and no page may show the template name.
