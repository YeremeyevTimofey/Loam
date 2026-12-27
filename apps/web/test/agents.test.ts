import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENTS, checkFolder, connectFor, detectOs, quoteArg, serverCommand, type AgentId, type Os } from '../src/app/lib/agents';
import { AGENT_SETUP_MESSAGE, LLMS_INSTALL_URL } from '../src/app/lib/links';

const PKG = 'memigo-mcp';
const TRICKY = ['/Users/sarah/Memigo', '/Users/sarah/My Memigo', "/Users/sarah/Sarah's Memigo", '/Users/sarah/$HOME/Memigo', '/Users/sarah/a`b`/Memigo', '/Users/sarah/semi;colon & amp/Memigo', '/Users/sarah/Папка Memigo', '/Users/sarah/star*glob?/Memigo', '~/Memigo', '/Users/sarah/"quoted"/Memigo'];
const cfg = (agent: AgentId, folder: string, os: Os = 'mac') => connectFor(agent, { os, npmPackage: PKG, folder });
const block = (agent: AgentId, kind: string, folder = '/Users/sarah/My Memigo', os: Os = 'mac') => cfg(agent, folder, os).blocks.find((b) => b.kind === kind)!;

describe('how each agent starts the server', () => {
  it('uses npx directly on Mac and Linux, and cmd /c npx on Windows', () => {
    expect(serverCommand({ os: 'mac', npmPackage: PKG, folder: '/x/Memigo' })).toEqual({ command: 'npx', args: ['-y', 'memigo-mcp', '--folder', '/x/Memigo'] });
    expect(serverCommand({ os: 'linux', npmPackage: PKG, folder: '/x/Memigo' })).toEqual({ command: 'npx', args: ['-y', 'memigo-mcp', '--folder', '/x/Memigo'] });
    expect(serverCommand({ os: 'windows', npmPackage: PKG, folder: 'C:\\Users\\Sarah\\Memigo' })).toEqual({ command: 'cmd', args: ['/c', 'npx', '-y', 'memigo-mcp', '--folder', 'C:\\Users\\Sarah\\Memigo'] });
  });

  it('lists the agents people ask for, Claude Desktop first, and only Claude Desktop needs no Node', () => {
    expect(AGENTS.map((a) => a.id)).toEqual(['claude-desktop', 'claude-code', 'cursor', 'codex', 'vscode', 'gemini', 'windsurf', 'other']);
    expect(AGENTS.filter((a) => !a.needsNode).map((a) => a.id)).toEqual(['claude-desktop']);
    expect(cfg('claude-desktop', '').blocks).toEqual([]);
  });
});

describe('JSON and TOML configs are valid for every system and every tricky path', () => {
  for (const folder of [...TRICKY, 'C:\\Users\\Sarah\\My Memigo', '\\\\server\\share\\Memigo']) {
    for (const os of ['mac', 'windows'] as const) {
      it(`${os}: ${folder}`, () => {
        const expected = serverCommand({ os, npmPackage: PKG, folder });
        for (const agent of ['cursor', 'windsurf', 'other'] as const) {
          const parsed = JSON.parse(block(agent, 'file', folder, os).text!);
          expect(parsed.mcpServers.memigo, agent).toEqual(expected);
        }
        expect(JSON.parse(block('gemini', 'file', folder, os).text!).mcpServers.memigo).toEqual({ ...expected, timeout: 60000 });
        expect(JSON.parse(block('vscode', 'file', folder, os).text!).servers.memigo).toEqual({ type: 'stdio', ...expected });
        const toml = parseToml(block('codex', 'file', folder, os).text!) as { mcp_servers: { memigo: { command: string; args: string[]; startup_timeout_sec: number } } };
        expect(toml.mcp_servers.memigo).toEqual({ ...expected, startup_timeout_sec: 60 });
      });
    }
  }

  it('the Cursor link carries the same config in base64, Unicode paths included', () => {
    for (const folder of ['/Users/sarah/Memigo', '/Users/sarah/Папка Memigo', '/Users/sarah/日本語']) {
      const href = block('cursor', 'link', folder).href!;
      const url = new URL(href);
      expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('cursor://anysphere.cursor-deeplink/mcp/install');
      expect(url.searchParams.get('name')).toBe('memigo');
      const decoded = JSON.parse(Buffer.from(url.searchParams.get('config')!, 'base64').toString('utf8'));
      expect(decoded).toEqual(serverCommand({ os: 'mac', npmPackage: PKG, folder }));
    }
  });

  it('the VS Code link carries name, type and command, URL-encoded', () => {
    const href = block('vscode', 'link', '/Users/sarah/Папка Memigo').href!;
    expect(href.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(href.slice('vscode:mcp/install?'.length)))).toEqual({ name: 'memigo', type: 'stdio', command: 'npx', args: ['-y', 'memigo-mcp', '--folder', '/Users/sarah/Папка Memigo'] });
  });
});

describe('the commands people paste into a terminal survive a real shell', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'memigo-agents-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  // Stand-ins for claude / codex / code that print the arguments they received, as JSON.
  for (const name of ['claude', 'codex', 'code']) {
    writeFileSync(path.join(dir, name), `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify(process.argv.slice(2)));\n`);
    chmodSync(path.join(dir, name), 0o755);
  }
  const run = (command: string): string[] => JSON.parse(execFileSync('sh', ['-c', command], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: '/home/someone' } }).toString());

  for (const folder of TRICKY) {
    it(`claude mcp add: ${folder}`, () => {
      expect(run(block('claude-code', 'command', folder).text!)).toEqual(['mcp', 'add', '--transport', 'stdio', '--scope', 'user', 'memigo', '--', 'npx', '-y', 'memigo-mcp', '--folder', folder]);
    });
    it(`codex mcp add: ${folder}`, () => {
      expect(run(block('codex', 'command', folder).text!)).toEqual(['mcp', 'add', 'memigo', '--', 'npx', '-y', 'memigo-mcp', '--folder', folder]);
    });
    it(`code --add-mcp: ${folder}`, () => {
      const argv = run(block('vscode', 'command', folder).text!);
      expect(argv[0]).toBe('--add-mcp');
      expect(JSON.parse(argv[1]!)).toEqual({ name: 'memigo', type: 'stdio', command: 'npx', args: ['-y', 'memigo-mcp', '--folder', folder] });
    });
  }

  it('a path that starts with ~ is quoted, so the server (not the shell) expands it', () => {
    expect(quoteArg('~/Memigo', 'mac')).toBe("'~/Memigo'");
    expect(run(block('claude-code', 'command', '~/Memigo').text!).at(-1)).toBe('~/Memigo');
  });
});

describe('Windows commands (shape only: they cannot run here)', () => {
  it('wrap the path in double quotes and go through cmd /c', () => {
    expect(block('claude-code', 'command', 'C:\\Users\\Sarah\\My Memigo', 'windows').text).toBe('claude mcp add --transport stdio --scope user memigo -- cmd /c npx -y memigo-mcp --folder "C:\\Users\\Sarah\\My Memigo"');
    expect(block('codex', 'command', 'D:\\Memigo', 'windows').text).toBe('codex mcp add memigo -- cmd /c npx -y memigo-mcp --folder "D:\\Memigo"');
  });
  it('config file locations follow the system', () => {
    expect(block('cursor', 'file', 'x', 'mac').file).toBe('~/.cursor/mcp.json');
    expect(block('cursor', 'file', 'x', 'windows').file).toBe('%USERPROFILE%\\.cursor\\mcp.json');
    expect(block('codex', 'file', 'x', 'windows').file).toBe('%USERPROFILE%\\.codex\\config.toml');
    expect(block('gemini', 'file', 'x', 'linux').file).toBe('~/.gemini/settings.json');
  });
  it('the VS Code command escapes the JSON for cmd', () => {
    const text = block('vscode', 'command', 'C:\\Memigo', 'windows').text!;
    expect(text.startsWith('code --add-mcp "{\\"name\\":\\"memigo\\"')).toBe(true);
  });
});

describe('what people paste as a folder path', () => {
  it('removes quotes, file:// links and trailing slashes', () => {
    expect(checkFolder('"/Users/sarah/My Memigo"', 'mac').path).toBe('/Users/sarah/My Memigo');
    expect(checkFolder("'/Users/sarah/Memigo/'", 'mac').path).toBe('/Users/sarah/Memigo');
    expect(checkFolder('file:///Users/sarah/My%20Memigo', 'mac').path).toBe('/Users/sarah/My Memigo');
    expect(checkFolder('file:///C:/Users/Sarah/Memigo', 'windows').path).toBe('C:\\Users\\Sarah\\Memigo');
    expect(checkFolder('"C:\\Users\\Sarah\\Memigo\\"', 'windows').path).toBe('C:\\Users\\Sarah\\Memigo');
    expect(checkFolder('   ', 'mac')).toEqual({ path: '', problem: null });
  });
  it('warns about the usual mistakes, and stays quiet when the path is fine', () => {
    expect(checkFolder('Memigo', 'mac').problem).toMatch(/full path/);
    expect(checkFolder('./Memigo', 'mac').problem).toMatch(/full path/);
    expect(checkFolder('C:\\Users\\Sarah\\Memigo', 'mac').problem).toMatch(/Windows-style/);
    expect(checkFolder('/Users/sarah/Memigo', 'windows').problem).toMatch(/Mac or Linux/);
    expect(checkFolder('C:\\Users\\50% off\\Memigo', 'windows').problem).toMatch(/Special characters/);
    expect(checkFolder('/Users/sarah/Notes', 'mac', 'Memigo').problem).toMatch(/called “Memigo”.*ends in “Notes”/);
    for (const [p, os] of [['/Users/sarah/Memigo', 'mac'], ['~/Memigo', 'mac'], ['C:\\Users\\Sarah\\Memigo', 'windows'], ['\\\\server\\share\\Memigo', 'windows']] as const) {
      expect(checkFolder(p, os, 'Memigo').problem, p).toBeNull();
    }
  });
  it('detects the system from the browser', () => {
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel')).toBe('mac');
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32')).toBe('windows');
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64')).toBe('linux');
  });
});

describe('the static buttons and files outside the app agree with the app', () => {
  const root = path.resolve(__dirname, '../../..');

  it('the "Add to Cursor" button in the README installs exactly what the app would for ~/Memigo, through an https address GitHub keeps', () => {
    const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
    const m = /\]\((https:\/\/cursor\.com\/install-mcp\?name=([^&)]+)&config=([^)\s]+))\)/.exec(readme);
    expect(m, 'the README has an Add to Cursor link').toBeTruthy();
    expect(m![2]).toBe('memigo');
    const config = JSON.parse(Buffer.from(decodeURIComponent(m![3]!), 'base64').toString('utf8'));
    expect(config).toEqual(serverCommand({ os: 'mac', npmPackage: PKG, folder: '~/Memigo' }));
    expect(readme).not.toContain('cursor://'); // GitHub removes links that are not http(s)
    // the app's own link carries the same config
    const appLink = block('cursor', 'link', '~/Memigo').href!;
    expect(appLink).toContain(`config=${m![3]}`);
  });

  it('llms-install.md (for agents such as Cline) shows the same start command as the app', () => {
    const text = readFileSync(path.join(root, 'llms-install.md'), 'utf8');
    const json = /```json\n([\s\S]*?)```/.exec(text)![1]!.replace('<FULL PATH OF THE MEMIGO FOLDER>', '/Users/sarah/Memigo');
    const entry = JSON.parse(json).mcpServers.memigo;
    expect(entry).toMatchObject(serverCommand({ os: 'mac', npmPackage: PKG, folder: '/Users/sarah/Memigo' }));
    expect(text).toContain('--check --folder');
  });

  it('the message a person sends their agent points at instructions that the site really serves, and says to ask first', () => {
    const hosted = readFileSync(path.join(root, 'apps/web/public/llms-install.md'), 'utf8');
    expect(hosted).toBe(readFileSync(path.join(root, 'llms-install.md'), 'utf8')); // the site and GitHub carry the same text
    expect(AGENT_SETUP_MESSAGE).toContain(LLMS_INSTALL_URL);
    expect(LLMS_INSTALL_URL).toMatch(/^https:\/\/[^/]+\/llms-install\.md$/);
    expect(AGENT_SETUP_MESSAGE).toMatch(/ask me before you change anything/);
    expect(AGENT_SETUP_MESSAGE.length).toBeLessThan(160); // short enough to type from a phone
    // what the agent is told to do: check Node, find the folder, ask before writing, check, tell the person what is next
    for (const part of ['node --version', '.memigo/state.json', 'Exactly one found', 'ask before you write it', '--check --folder', 'Run my Memigo onboarding interview', 'memigo_init']) {
      expect(hosted.toLowerCase(), part).toContain(part.toLowerCase());
    }
    expect(hosted).not.toMatch(/\{\{/);
  });

  it('the settings files llms-install.md names for each client are the ones the app writes down', () => {
    const text = readFileSync(path.join(root, 'llms-install.md'), 'utf8');
    for (const [agent, shown] of [['cursor', '~/.cursor/mcp.json'], ['gemini', '~/.gemini/settings.json'], ['windsurf', '~/.codeium/windsurf/mcp_config.json'], ['vscode', '.vscode/mcp.json'], ['codex', '~/.codex/config.toml']] as const) {
      const files = cfg(agent, '/Users/sarah/Memigo').blocks.filter((b) => b.kind === 'file').map((b) => b.file);
      expect(files, agent).toContain(shown);
      expect(text, agent).toContain(shown);
    }
    expect(text).toContain(`claude mcp add --transport stdio --scope user memigo -- npx -y ${PKG} --folder`);
    expect(text).toContain(`codex mcp add memigo -- npx -y ${PKG} --folder`);
  });
});
