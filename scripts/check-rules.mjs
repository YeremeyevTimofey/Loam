#!/usr/bin/env node
// Static checks for the rules of the spec that code review would otherwise have to remember (§0, §12C, §15, §16).
// Each rule names the acceptance criterion it backs. Run with `npm run check:rules`.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    // `.claude` holds other sessions' working copies of the repository, `private`, `memigo-docs` and `Materials` the maintainer's own
    // notes (never committed): none of them is part of the repository
    if (['node_modules', 'dist', '.vite', 'coverage', '.claude', 'private', 'memigo-docs', 'Materials'].includes(name)) return [];
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
const read = (p) => readFileSync(p, 'utf8');
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');

import { execFileSync } from 'node:child_process';
import { site } from './lib/site-node.mjs';

const failures = [];
let checks = 0;
const rule = (name, backs, violations) => {
  checks += 1;
  if (violations.length) failures.push({ name, backs, violations });
  console.log(`${violations.length ? '✗' : '✓'} ${name}  [${backs}]`);
};
const scan = (files, test) => files.flatMap((f) => {
  const code = read(f);
  return test(code, f).map((hit) => `${rel(f)}: ${hit}`);
});
const grep = (code, re) => [...code.matchAll(re)].map((m) => m[0].slice(0, 80));

const under = (dir, exts) => (existsSync(path.join(root, dir)) ? walk(path.join(root, dir)).filter((f) => exts.some((e) => f.endsWith(e))) : []);
const webSrc = under('apps/web/src', ['.ts', '.tsx', '.css']).filter((f) => !/demo-data/.test(f));
const appCode = under('apps/web/src/app', ['.ts', '.tsx']);
const coreCode = under('packages/loam-core/src', ['.ts']);
const serverCode = under('apps/mcp-server/src', ['.ts']);
const allProductCode = [...appCode, ...coreCode, ...serverCode];

// --- §12C / acceptance 6: colours live in tokens.css only
rule('no hard-coded colours outside tokens.css', '6', scan(
  [...webSrc.filter((f) => !f.endsWith('tokens.css')), ...['index.html', 'install.html', 'app/index.html'].map((f) => path.join(root, 'apps/web', f))],
  (code, f) => grep(code.split('\n').filter((l) => !/theme-color/.test(l)).join('\n'), /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])|\brgba?\(|\bhsla?\(|\boklch\(|\bcolor\(/g),
));

// --- acceptance 4: the File System Access API is used by FsStore only
rule('File System Access API only inside store/', '4', scan(
  appCode.filter((f) => !rel(f).startsWith('apps/web/src/app/store/')),
  (code) => grep(stripComments(code), /showDirectoryPicker|FileSystemDirectoryHandle|FileSystemFileHandle|getDirectoryHandle|getFileHandle|createWritable|requestPermission|queryPermission/g),
));

// --- texts must not point at a button, screen or tool that no longer exists (found by testing real agents: the connect screen still
// told people to press "Sync to agents" and an error named a removed tool). Tests and the changelog-like docs may mention history.
const REMOVED = /Sync to agents|View audit log|Rebuild skill|Check health|Health screen|Overview screen|memigo_generate_skill|memigo_list_skills|memigo_set_skill_review/g;
rule('no text names a button, screen or tool that was removed', '0.2.0', scan(
  [...allProductCode, ...['index.html', 'install.html'].map((f) => path.join(root, 'apps/web', f)), ...under('docs/templates', ['.tmpl']), path.join(root, 'apps/mcp-server/manifest.json')],
  (code) => grep(code, REMOVED),
));

// --- the one rule against made-up names, dates, numbers and promises is said the same way in the pasted chat text and in the MCP
// server's instructions (testing real agents showed both places need it; the two must not drift apart)
rule('the chat text and the MCP instructions both carry the rule against made-up names, dates, numbers and promises', '0.2.0', (() => {
  const constants = read(path.join(root, 'packages/loam-core/src/constants.ts'));
  const bad = [];
  for (const name of ['SOURCE_RULE_CHAT', 'SOURCE_RULE_AGENT']) {
    const line = constants.split('\n').find((l) => l.startsWith(`export const ${name}`)) ?? '';
    if (!/names, dates, numbers and promises/.test(line) || !/otherwise leave them out/.test(line)) bad.push(`constants.ts: ${name} is missing or lost its words`);
  }
  if (!/SOURCE_RULE_CHAT/.test(read(path.join(root, 'packages/loam-core/src/chat-context.ts')).replace(/import[^\n]*\n/g, ''))) bad.push('chat-context.ts does not use SOURCE_RULE_CHAT');
  if (!/\$\{SOURCE_RULE_AGENT\}/.test(read(path.join(root, 'apps/mcp-server/src/server.ts')))) bad.push('server.ts instructions do not carry SOURCE_RULE_AGENT');
  return bad;
})());

// --- §15 / acceptance 28: no outgoing network calls anywhere in the product
// scanner.ts is exempt: it lists these words as patterns to detect in other people's skills; it calls none of them.
rule('no network calls in the app, the MCP server or the core', '28', scan(
  allProductCode.filter((f) => !f.endsWith('loam-core/src/scanner.ts')),
  (code) => grep(stripComments(code), /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|node:(https?|net|dgram|dns|tls|http2)\b|require\(['"](https?|net|dgram|dns|tls)['"]\)|child_process|\bnavigator\.connection\b/g),
));
const URL_ALLOWED = new Set(['apps/web/src/app/lib/links.ts', 'packages/loam-core/src/constants.ts']);
rule('URLs in code are only links shown to people (allow-listed files)', '28', scan(
  allProductCode.filter((f) => !URL_ALLOWED.has(rel(f))),
  (code) => grep(stripComments(code), /https?:\/\/[^\s'"`)]+/g),
));

// The same promise, checked on what is actually shipped (needs `npm run build`).
const dist = path.join(root, 'apps/web/dist');
const shipped = existsSync(dist) ? walk(dist).filter((f) => f.endsWith('.js')) : [];
rule('built files make no requests: no fetch, WebSocket, EventSource or beacon', '28', shipped.length === 0 ? ['apps/web/dist is missing (run `npm run build`)'] : scan(
  shipped,
  (code) => grep(code, /\bfetch\(|new WebSocket\(|new EventSource\(|sendBeacon\(/g),
));

// --- §0 / §15: no storage of user data outside their folder, no cookies, no accounts
rule('no localStorage, sessionStorage or cookies', '§0', scan(appCode, (code) => grep(stripComments(code), /localStorage|sessionStorage|document\.cookie|indexedDB\.open/g)));

// --- acceptance 38 / §15: analytics on / and /install only, never in /app
const html = (f) => read(path.join(root, 'apps/web', f));
const ANALYTICS = /plausible|cloudflareinsights|googletagmanager|google-analytics|gtag\(|matomo|segment\.|mixpanel|hotjar/i;
rule('no analytics in the app (entry page and source)', '38', [
  ...(ANALYTICS.test(stripComments(html('app/index.html'))) ? ['apps/web/app/index.html'] : []),
  ...scan(appCode, (code) => (ANALYTICS.test(stripComments(code)) ? ['mentions an analytics service'] : [])),
]);
const rendered = (f) => (existsSync(path.join(root, 'apps/web/dist', f)) ? read(path.join(root, 'apps/web/dist', f)) : null);
rule('analytics script present on / and /install (rendered pages)', '38', ['index.html', 'install.html'].filter((f) => {
  const page = rendered(f);
  return page === null || !new RegExp(`<script defer data-domain="${site.analytics.domain.replace(/\./g, '\\.')}" src="${site.analytics.script.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"`).test(page);
}));
rule('analytics is the only external resource on the landing page and /install (rendered pages)', '33', ['index.html', 'install.html'].flatMap((f) => {
  const page = rendered(f);
  if (page === null) return [`${f}: apps/web/dist is missing (run \`npm run build\`)`];
  return [...stripComments(page).matchAll(/<(script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)="(https?:)?\/\/([^"/]+)[^"]*"[^>]*>/g)]
    .filter((m) => !(m[1] === 'link' && /rel="(canonical|alternate)"/.test(m[0])) && m[3] !== new URL(site.analytics.origin).host)
    .map((m) => `${f}: ${m[0].slice(0, 90)}`);
}));
rule('no placeholder was left unfilled in the built pages, _headers or _redirects', '§15', ['index.html', 'install.html', '404.html', '_headers', '_redirects'].flatMap((f) => {
  const text = rendered(f);
  return text === null ? [`${f}: missing (run \`npm run build\`)`] : (text.match(/\{\{\w+\}\}/g) ?? []).map((m) => `${f}: ${m}`);
}));
rule('no external fonts, scripts, stylesheets or images referenced from CSS or TS', '§0', scan(
  [...webSrc, ...under('apps/web/src/styles', ['.css'])],
  (code) => grep(code, /@import\s+url\(\s*['"]?https?:|url\(\s*['"]?https?:|fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg\.com|jsdelivr/g),
));
rule('the app page ships a Content-Security-Policy that blocks connections', '§15', existsSync(path.join(root, 'apps/web/dist/app/index.html')) && /connect-src &#39;none&#39;|connect-src 'none'/.test(read(path.join(root, 'apps/web/dist/app/index.html'))) ? [] : ['dist/app/index.html has no connect-src \'none\' (run `npm run build` first)']);
rule('the service worker stores no page address that ends in index.html (a host redirects it, and a stored redirect breaks every later visit)', '§15', (() => {
  const file = path.join(root, 'apps/web/dist/sw.js');
  if (!existsSync(file)) return ['dist/sw.js is missing (run `npm run build`)'];
  const list = /const PRECACHE = (\[.*?\]);/s.exec(read(file));
  if (!list) return ['dist/sw.js: the PRECACHE list was not found, so this rule cannot check it'];
  return JSON.parse(list[1]).filter((u) => /index\.html$/.test(u)).map((u) => `dist/sw.js stores ${u}`);
})());

// --- acceptance 12: tool names
rule('every MCP tool is called memigo_*', '12', scan(under('apps/mcp-server/src', ['.ts']), (code) =>
  [...code.matchAll(/\bname:\s*'([a-z_]+)',\s*\n\s*title:/g)].map((m) => m[1]).filter((n) => !n.startsWith('memigo_')),
));
rule('the manifest advertises only memigo_* tools', '12', JSON.parse(read(path.join(root, 'apps/mcp-server/manifest.json'))).tools.map((t) => t.name).filter((n) => !n.startsWith('memigo_')));

// --- acceptance 25 / §14.5: a review verdict never decides access
const VERDICT_OK = new Set([
  'packages/loam-core/src/schema.ts', 'packages/loam-core/src/skills.ts', 'packages/loam-core/src/ops-skills.ts', 'packages/loam-core/src/lint.ts',
  'apps/web/src/app/screens/Skills.tsx', 'apps/web/src/app/components/SkillDialogs.tsx',
  'packages/loam-core/src/chat-context.ts', // only to say "not reviewed yet" in a notice; the copy is made either way
]);
rule('review verdicts are only recorded and shown, never used for access', '25', scan(
  [...allProductCode],
  (code, f) => (VERDICT_OK.has(rel(f)) ? [] : grep(stripComments(code), /review_verdict|\.reviewed\b/g)),
));
rule('the code says why a verdict grants nothing', '25', /must never be used as an access check/.test(read(path.join(root, 'packages/loam-core/src/ops-skills.ts'))) ? [] : ['comment missing in ops-skills.ts']);
rule('verdict and reviewed are not read inside the scanner, the write policy or the stores', '25', scan(
  ['scanner.ts', 'policy.ts', 'store-base.ts'].map((f) => path.join(root, 'packages/loam-core/src', f)).concat(under('apps/mcp-server/src', ['node-store.ts'])),
  (code) => grep(stripComments(code), /review_verdict|reviewed/g),
));

// --- §4.2: one scanner, one lint, in loam-core only
rule('the scanner and the lint rules exist only in loam-core', '§4.2', scan(
  [...appCode, ...serverCode],
  (code) => grep(stripComments(code), /ignore (all )?previous|BULK_READ|INCLUDE_CONTENTS|const RULES\b|function scanSkill|function runLint/g),
));

// --- "Copy for any chat" is a one-way copy: it reads, shows and hands text to the clipboard or a download, nothing else
const CHAT_FILES = [
  path.join(root, 'packages/loam-core/src/chat-context.ts'),
  path.join(root, 'apps/web/src/app/components/ChatCopyDialog.tsx'),
];
rule('copy for any chat never writes to the folder', 'chat', scan(
  CHAT_FILES,
  (code) => grep(stripComments(code), /\bwriteFile\b|\bdeleteFile\b|\brestore\s*\(|\bapplyPlan\b|\bcommitPlan\b|\bpropose\b|\bstage\s*\(|\bnewPlan\b|\bappendAudit\b|\bmergePlans\b/g),
));
rule('copy for any chat wraps imported skills as data and neutralises forged markers', 'chat', (() => {
  const core = stripComments(read(CHAT_FILES[0]));
  return /wrapImported\(/.test(core) && /IMPORTED_NOTICE_CHAT/.test(core) && /source === 'imported'/.test(core) && /<\\\\\/example/.test(core) ? [] : ['chat-context.ts no longer frames imported text or protects the example tag'];
})());
rule('copy for any chat checks the ticked text for keys and passwords before it is copied', 'chat', (() => {
  const core = stripComments(read(CHAT_FILES[0]));
  const ui = stripComments(read(CHAT_FILES[1]));
  return /findSecretLike\(/.test(core) && /chatNotices\(/.test(ui) ? [] : ['the secret check is not wired into the dialog'];
})());

// --- §0: nothing added that the spec forbids
const pkg = (p) => JSON.parse(read(path.join(root, p)));
const forbidden = /openai|@anthropic-ai\/sdk|express|fastify|firebase|supabase|auth0|clerk|next-auth|axios|socket\.io|mixpanel|posthog|@sentry/;
rule('no LLM SDK, backend framework, auth or tracking dependency', '§0', ['apps/web/package.json', 'apps/mcp-server/package.json', 'packages/loam-core/package.json']
  .flatMap((p) => Object.keys({ ...pkg(p).dependencies, ...pkg(p).devDependencies }).filter((d) => forbidden.test(d)).map((d) => `${p}: ${d}`)));

// --- §7: writes are fenced
rule('writes outside the base are impossible: NodeStore checks real paths', '§7', /realpath/.test(read(path.join(root, 'apps/mcp-server/src/node-store.ts'))) && /normalizeRelPath/.test(read(path.join(root, 'packages/loam-core/src/store-base.ts'))) ? [] : ['path guard missing']);

// --- addresses live in site.config.json only
const ADDRESS_FILES = [
  ...under('apps/web/src', ['.ts', '.tsx']).filter((f) => !/demo-data/.test(f)),
  ...under('apps/mcp-server/src', ['.ts']),
  ...under('apps/mcp-server/scripts', ['.mjs']),
  ...under('packages/loam-core/src', ['.ts']).filter((f) => !f.endsWith('constants.ts')),
  ...['index.html', 'install.html', '404.html', 'app/index.html', '_headers.template'].map((f) => path.join(root, 'apps/web', f)),
  path.join(root, 'apps/mcp-server/manifest.json'),
];
rule('no domain, repository or package address typed outside site.config.json', '§0', scan(
  ADDRESS_FILES,
  (code) => grep(code, new RegExp(`github\\.com/${site.github.owner}|${site.host.replace(/\./g, '\\.')}|npmjs\\.com/package|plausible\\.io`, 'g')),
));
rule('the address the core quotes in messages matches the site address', '§0', new RegExp(`'${site.appUrl.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}'`).test(read(path.join(root, 'packages/loam-core/src/constants.ts'))) ? [] : [`APP_URL in constants.ts is not ${site.appUrl}`]);
const versions = ['package.json', 'apps/mcp-server/package.json', 'apps/mcp-server/manifest.json'].map((f) => [f, JSON.parse(read(path.join(root, f))).version]);
rule('the root, the server package and the extension manifest carry one version', '§0', new Set(versions.map(([, v]) => v)).size === 1 ? [] : versions.map(([f, v]) => `${f}: ${v}`));
rule('README.md and llms-install.md are generated from their templates and up to date', '§0', (() => {
  try {
    execFileSync('node', [path.join(root, 'scripts/readme.mjs'), '--check'], { stdio: 'pipe' });
    return [];
  } catch (error) {
    return [String(error.stderr ?? error.message).trim()];
  }
})());
// The product was called Loam before version 0.2. The old name may only be left in the internal code names and where an old
// folder or configuration is read.
{
  const INTERNAL = /@loam\/|loam-core|LoamError|createLoamServer|__loamRequire|(?<![\w)\]!?])\.loam(?![a-z])/g;
  const READS_OLD = new Set(['packages/loam-core/src/constants.ts', 'packages/loam-core/src/scanner.ts', 'packages/loam-core/test/migrate.test.ts', 'apps/mcp-server/src/cli.ts', 'apps/mcp-server/test/cli.test.ts', 'apps/web/src/app/screens/Start.tsx', 'docs/ARCHITECTURE.md', 'e2e/app.e2e.ts', 'scripts/check-rules.mjs', 'packages/loam-core/src/migrate.ts', 'package-lock.json']);
  const text = walk(root).filter((f) => /\.(m?[jt]sx?|json|md|tmpl|html|css|yml|svg|webmanifest)$|LICENSE$/.test(f) && !READS_OLD.has(rel(f)) && !/^(test-results|playwright-report)\//.test(rel(f)));
  rule('the old product name is not used in public texts', '§0', scan(text, (code) => grep(code.replace(INTERNAL, ''), /.{0,30}loam.{0,30}/gi)));
}

rule('the server package name is the one in site.config.json', '§0', JSON.parse(read(path.join(root, 'apps/mcp-server/scripts/npm-pack.mjs').replace('npm-pack.mjs', '../package.json'))).name === '@loam/mcp-server' && /site\.npmPackage/.test(read(path.join(root, 'apps/mcp-server/scripts/npm-pack.mjs'))) ? [] : ['npm-pack.mjs does not use site.npmPackage']);

// --- links into the repository: they point at this repository, and at files that exist
const repoUrlPattern = new RegExp(`${site.githubUrl.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:/(blob|tree)/${site.branch}/([^\\s"'<>)\\]]*))?`, 'g');
rule('the repository address in constants.ts, package.json and the hand-written files is the one in site.config.json', 'links', (() => {
  const bad = [];
  if (!new RegExp(`REPO_URL = '${site.githubUrl.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}'`).test(read(path.join(root, 'packages/loam-core/src/constants.ts')))) bad.push(`REPO_URL in constants.ts is not ${site.githubUrl}`);
  const rootPkg = JSON.parse(read(path.join(root, 'package.json')));
  if (rootPkg.repository?.url !== `git+${site.githubUrl}.git`) bad.push(`package.json repository is ${rootPkg.repository?.url}`);
  if (rootPkg.bugs?.url !== site.issuesUrl) bad.push(`package.json bugs is ${rootPkg.bugs?.url}`);
  // an address typed in a markdown or yaml file that looks like this repository (same owner or same name) must be exactly this repository:
  // forks and typos show up here, while links to other people's repositories are fine
  const handWritten = [...walk(root).filter((f) => /\.(md|ya?ml)$/.test(f) && !rel(f).startsWith('apps/web/src/demo-data/')), ];
  for (const f of handWritten) {
    for (const m of read(f).matchAll(/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g)) {
      const mine = m[1].toLowerCase() === site.github.owner.toLowerCase() || m[2].toLowerCase() === site.github.repo.toLowerCase();
      if (mine && `${m[1]}/${m[2]}` !== `${site.github.owner}/${site.github.repo}`) bad.push(`${rel(f)}: ${m[0]}`);
    }
  }
  return bad;
})());

const slugOfHeading = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
const anchorsOf = (file) => new Set([...read(file).matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((m) => slugOfHeading(m[1].replace(/[`*_]/g, ''))));
/** Is `target` (a repo-relative path, optional #anchor) a real file or folder? Returns a problem or null. */
const repoPathProblem = (target, kind) => {
  const [p0, anchor] = target.split('#');
  const full = path.join(root, p0);
  if (!existsSync(full)) return `${p0} does not exist`;
  const isDir = statSync(full).isDirectory();
  if (kind === 'dir' && !isDir) return `${p0} is a file, not a folder`;
  if (kind === 'file' && isDir) return `${p0} is a folder, not a file`;
  if (anchor && !(p0.endsWith('.md') && anchorsOf(full).has(anchor))) return `${p0} has no heading "#${anchor}"`;
  return null;
};
rule('every link into the repository (pages, app, README, docs) points at a file, folder or heading that exists', 'links', (() => {
  const bad = [];
  const check = (where, target, kind) => { const problem = repoPathProblem(target, kind); if (problem) bad.push(`${where}: ${problem}`); };
  // pages: {{file:...}} / {{dir:...}} placeholders in the sources
  for (const f of ['index.html', 'install.html', '404.html'].map((x) => path.join(root, 'apps/web', x))) {
    for (const m of read(f).matchAll(/\{\{(file|dir):([^}\s]+)\}\}/g)) check(rel(f), m[2], m[1]);
  }
  // the app: repoFile('...') / repoDir('...')
  for (const f of appCode) {
    for (const m of stripComments(read(f)).matchAll(/\brepo(File|Dir)\(\s*'([^']+)'\s*\)/g)) check(rel(f), m[2], m[1].toLowerCase());
  }
  // what was actually built
  for (const f of ['index.html', 'install.html', '404.html']) {
    const page = rendered(f);
    if (page === null) { bad.push(`${f}: apps/web/dist is missing (run \`npm run build\`)`); continue; }
    for (const m of page.matchAll(repoUrlPattern)) if (m[1]) check(`dist/${f}`, decodeURIComponent(m[2]), m[1] === 'blob' ? 'file' : 'dir');
  }
  // markdown: relative links
  for (const f of [path.join(root, 'README.md'), path.join(root, 'llms-install.md'), path.join(root, 'SECURITY.md'), path.join(root, 'CONTRIBUTING.md'), ...under('docs', ['.md'])]) {
    for (const m of stripComments(read(f)).matchAll(/\]\(([^)\s]+)\)/g)) {
      const link = m[1];
      if (/^(https?:|mailto:)/.test(link)) continue;
      const [p0, anchor] = link.split('#');
      const target = p0 === '' ? f : path.resolve(path.dirname(f), p0);
      if (!existsSync(target)) { bad.push(`${rel(f)}: ${link} does not exist`); continue; }
      if (anchor && target.endsWith('.md') && !anchorsOf(target).has(anchor)) bad.push(`${rel(f)}: ${link} has no such heading`);
    }
  }
  // links to the repository typed out in markdown or yaml (blob/tree)
  for (const f of walk(root).filter((x) => /\.(md|ya?ml)$/.test(x) && !rel(x).startsWith('apps/web/src/demo-data/'))) {
    for (const m of read(f).matchAll(repoUrlPattern)) if (m[1]) check(rel(f), decodeURIComponent(m[2]), m[1] === 'blob' ? 'file' : 'dir');
  }
  return bad;
})());
rule('the app opens links out of the page in a new tab, never in place', 'links', scan(
  appCode,
  (code) => grep(stripComments(code), /<a\b[^>]*href=\{?\s*(?:REPO_URL|ISSUES_URL|RELEASES_URL|repoFile|repoDir)[^>]*>/g)
    .filter((tag) => !/target="_blank"/.test(tag)),
));

console.log(`\n${checks - failures.length}/${checks} rules hold.`);
if (failures.length) {
  for (const f of failures) {
    console.error(`\n✗ ${f.name} [${f.backs}]`);
    for (const v of f.violations.slice(0, 12)) console.error(`    ${v}`);
  }
  process.exit(1);
}
