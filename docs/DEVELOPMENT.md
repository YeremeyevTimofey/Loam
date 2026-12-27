# Development

Requirements: **Node 22 or newer**, npm 10. First time on a machine: `npx playwright install chromium firefox webkit`.

```bash
npm install
npm run dev              # Vite dev server: landing /, install guide /install, app /app (http://localhost:5173)
```

Open `/app?demo=1` for the sample knowledge base (any browser), or `/app` in Chrome or Edge for a real folder.

The download address `/download/memigo.mcpb` goes to GitHub Releases on the real site, and there is no release until you publish one (GitHub answers "404"). The dev server therefore hands out the extension you built with `npm run pack:mcpb` instead, and tells you how to build it if it is missing. `npm run preview` behaves like the real host and always redirects.

## Commands

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` over every workspace (strict) |
| `npm test` | Unit and integration tests: core, MCP server over the real protocol, the agent config generator (with real JSON/TOML parsers and a real shell), the sample base, the packed `.mcpb` over stdio, tool sizes with a real tokenizer |
| `npm run build` | `apps/web/dist`: landing, install guide, app, 404, service worker, `_headers`, `_redirects` |
| `npm run check:rules` | Static audit of the spec's rules on source and on built files (needs `npm run build`) |
| `npm run pack:mcpb` | `apps/mcp-server/dist/memigo.mcpb`, the Claude Desktop extension |
| `npm run pack:npm` | `apps/mcp-server/dist/npm-out/memigo-mcp-<version>.tgz`, the npm package for every other agent, and `dist/npm/server.json` for the MCP Registry |
| `npm run test:e2e` | Builds, then drives Chromium, Firefox and WebKit against the build; also installs the npm tarball with `npx` and talks to it over MCP (needs network) |
| `npm run demo:build` | Regenerates the derived files of the sample base and `summary.json` (a test fails if they drift) |
| `npm run readme` | Regenerates `README.md` and `llms-install.md` from `docs/templates/*.tmpl` |
| `npm run assets` · `npm run screenshots` | Brand files; landing and install images |
| `npm run verify` | Everything above, in order. About 2.5 minutes, most of it the browser tests |
| `npm run verify:quick` | What a pull request runs: the same checks, with only the critical browser tests (Chromium). About 40 seconds |

**Two levels of browser tests.** A test tagged `{ tags: ['critical'] }` covers a flow or a guarantee that must never break: the user's files, the safety scan, the network and CSP rules, the download and the npm package. Keep that list short (about 20). The rest (accessibility, Firefox and WebKit, phone layouts, offline, links) runs after a merge into `main` and on a manual run of the CI workflow, so a failure there shows up after the merge. Run `npm run verify` yourself before a pull request that changes layout, styles or the service worker.

## Where things are

```
site.config.json            every address: domain, repository, npm package, analytics
apps/web/                   index.html (landing), install.html, 404.html, app/index.html
  src/app/                  the React app: screens, components, store (FsStore, DemoStore), lib/agents.ts
  src/landing/              build-time generators for the landing page and the install guide
  src/demo-data/kb/         the sample knowledge base (authored files + files derived by npm run demo:build)
  _headers.template         security headers (analytics host filled in at build time)
apps/mcp-server/            src/ (server, CLI, tools), manifest.json (Claude Desktop), scripts/ (build, pack)
packages/loam-core/         schema, scanner, processes and skills, context, lint, KbStore: shared by app and server
e2e/                        browser tests and the npm package test
scripts/                    demo data, assets, screenshots, rules audit, README generator
```

## Changing things

- **An address** (domain, repository, package name): edit `site.config.json`, then `npm run readme && npm run build`.
- **A link into the repository** (a file, a folder or a heading on GitHub): in the pages write `{{file:docs/ARCHITECTURE.md#context-lint}}` or `{{dir:apps/mcp-server}}`; in the app use `repoFile('…')` / `repoDir('…')` from `lib/links.ts`; in `README.md.tmpl` and the other markdown files use ordinary relative links. All of them are built from `site.config.json` (owner, repo, branch) and `npm run check:rules` fails if one points at a file, folder or heading that does not exist. The few addresses typed by hand in markdown and yaml (`CONTRIBUTING.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/config.yml`) are checked against the config too.
- **The interview**: `packages/loam-core/src/interview.ts`. Users get it through *Profile → Redo interview → Update interview script* (shown only when the script in their folder is not the newest); the server reads the copy in their folder.
- **Skills and processes**: Memigo ships no ready-made skills and makes none by itself. A skill is made when the user asks (`planCreateSkill` in `ops-skills.ts`, body from `buildCreatedSkillBody` in `skillgen.ts`; a test checks that it passes the scanner, names no Memigo tool and points at no path in the folder). A process is a pipeline: the Steps section of `process.md` (`parseSteps` / `renderSteps` in `process.ts`) and the rules the agent follows to keep them are in `templates.ts` (AGENTS.md) and the description of `memigo_add_process`. The search for the skill or process that fits a task is `packages/loam-core/src/skill-find.ts`; what the agent says about processes and skills after the interview is `skillsIntroForAgent` in `ops-interview.ts`.
- **The sample base**: edit the authored files in `apps/web/src/demo-data/kb/` (profile, process, corrections, examples, context, the imported skill; the two created skills are made by `scripts/lib/demo.ts`), then `npm run demo:build`. Keep it believable.
- **A new agent in the connect screen**: add it to `AGENTS` and `connectFor` in `apps/web/src/app/lib/agents.ts`, with tests in `apps/web/test/agents.test.ts`.
- **A scanner rule**: `packages/loam-core/src/scanner.ts`. Add a fixture under `packages/loam-core/test/fixtures/` and a test; also add a benign sentence that must keep passing.
- **Colours**: only in `apps/web/src/styles/tokens.css` (`check:rules` fails on a hard-coded colour).

## CI and deploys

`.github/workflows/ci.yml` runs on Linux: the quick level on every pull request, the full one on every push to `main`; *Run workflow* on the Actions tab runs the full one on any branch. On Linux the packed extension has no SQLite binary, so that one test is skipped there, and the tests of folder paths spelled with other capitals pass without checking anything. `macos.yml` runs these for real on every push to `main` and by hand. It is separate because GitHub is often short of macOS machines: a run that ends with "The job was not acquired by Runner" checked nothing and says nothing about the code, so rerun it, or run `npm run pack:mcpb` and then `npm test` on a Mac. `deploy-web.yml` publishes `apps/web/dist` to Cloudflare Pages on every push to `main`. `release-mcpb.yml` publishes a release on a `v*` tag. See [PUBLISHING.md](PUBLISHING.md).
