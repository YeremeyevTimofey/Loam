// Builds the npm package that every agent except Claude Desktop starts with `npx -y memigo-mcp --folder <path>`.
// The server code is one bundled file; only the native SQLite module is a normal dependency (it ships prebuilt
// binaries inside the package, so nothing is compiled on the user's machine).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mcpName, serverJson } from '../../../scripts/lib/registry.mjs';
import { site } from '../../../scripts/lib/site-node.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '../..');
const stage = path.join(root, 'dist/npm');
const outDir = path.join(root, 'dist/npm-out');

execFileSync('node', [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'inherit' });
rmSync(stage, { recursive: true, force: true });
rmSync(outDir, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
mkdirSync(outDir, { recursive: true });

const { version } = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const sqliteRange = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies['better-sqlite3'];

cpSync(path.join(root, 'dist/server/index.mjs'), path.join(stage, 'index.mjs'));
cpSync(path.join(repo, 'LICENSE'), path.join(stage, 'LICENSE'));
writeFileSync(
  path.join(stage, 'package.json'),
  `${JSON.stringify(
    {
      name: site.npmPackage,
      version,
      description: 'MCP server for your Memigo knowledge base: gives MCP-capable agents such as Claude, Cursor, Codex, Gemini CLI and VS Code your work context.',
      keywords: ['mcp', 'model-context-protocol', 'ai-agents', 'knowledge-base', 'claude', 'cursor', 'codex', 'gemini', 'agents-md', 'skills', 'local-first'],
      license: 'MIT',
      author: site.author,
      homepage: site.siteUrl,
      repository: { type: 'git', url: `git+${site.githubUrl}.git` },
      bugs: { url: site.issuesUrl },
      // Name used by the official MCP registry (io.github.<owner>/<name>); server.json below carries the same name.
      mcpName: mcpName(site),
      type: 'module',
      bin: { [site.npmPackage]: 'index.mjs' },
      files: ['index.mjs', 'README.md', 'LICENSE'],
      engines: { node: '>=22' },
      dependencies: { 'better-sqlite3': sqliteRange },
    },
    null,
    2,
  )}\n`,
);
// For `mcp-publisher publish` (docs/PUBLISHING.md). It is not part of the npm package: "files" above leaves it out.
writeFileSync(path.join(stage, 'server.json'), `${JSON.stringify(serverJson({ site, version }), null, 2)}\n`);
writeFileSync(
  path.join(stage, 'README.md'),
  `# ${site.npmPackage}

The MCP server of [Memigo](${site.siteUrl}): it lets your AI agent read (and, when you ask, update) the knowledge base folder you set up in the [Memigo app](${site.appUrl}). It runs on your computer, makes no network requests and only touches that folder.

\`\`\`bash
npx -y ${site.npmPackage} --folder /path/to/your/memigo/folder
\`\`\`

You normally do not run this yourself: add it to your agent's MCP settings. The Memigo app (**Connect your agent**) shows the exact steps and config for Claude Code, Cursor, Codex, VS Code, Gemini CLI, Windsurf and others. Claude Desktop users install the one-click extension instead: ${site.installUrl}

Options: \`--folder <path>\` (or \`MEMIGO_FOLDER\`), \`--check\` (diagnose Node, the folder and search), \`--version\`, \`--help\`. Requires Node 22 or newer.

Source: ${site.githubUrl} · [Documentation](${site.fileUrl('docs/ARCHITECTURE.md')}) · [Report a problem](${site.issuesUrl}) · [Releases](${site.releasesUrl}) · MIT licence ([LICENSE](${site.fileUrl('LICENSE')}))
`,
);
execFileSync('npm', ['pack', stage, '--pack-destination', outDir], { cwd: repo, stdio: 'inherit' });
console.log(`\nPackage staged in ${path.relative(repo, stage)} (with server.json for the MCP Registry); tarball in ${path.relative(repo, outDir)}`);
