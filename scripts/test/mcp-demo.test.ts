import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countTokens } from '../../packages/loam-core/src/tokens';
import { createContext } from '../../apps/mcp-server/src/context';
import { createLoamServer } from '../../apps/mcp-server/src/server';
import { buildDemoBase } from '../lib/demo';

/** The size promises of §7, measured with a real tokenizer on the sample base (5 processes, 3 skills). */
describe('MCP tool sizes on the sample base (acceptance 26)', () => {
  let dir: string;
  let client: Client;
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[] };
    return r.content.map((c) => c.text).join('\n');
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'memigo-demo-'));
    for (const [rel, content] of await buildDemoBase()) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), content);
    }
    const ctx = createContext(dir);
    const server = createLoamServer(ctx);
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'size-test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  afterAll(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('memigo_overview is under 500 tokens', async () => {
    const text = await call('memigo_overview');
    expect(countTokens(text), text).toBeLessThan(500);
    expect(text).toContain('Sarah Chen, Account manager at Northlight');
    expect(text).toContain('weekly-client-report');
  });

  it('memigo_find_skill answers in few tokens, tells imported skills apart and points at the process when there is no skill', async () => {
    const text = await call('memigo_find_skill', { task: 'make a snapshot of a competitor' });
    expect(countTokens(text), text).toBeLessThan(400);
    expect(text).toMatch(/competitor-snapshot — .*\[imported; read; reviewed: safe; scanner warn\]/);
    const weekly = await call('memigo_find_skill', { task: 'write the weekly client report' });
    expect(weekly).toMatch(/weekly-client-report — .*\[created; read; ~33\.3 h\/year\]/);
    const idea = await call('memigo_find_skill', { task: 'send the follow-up after my call' });
    expect(idea).toContain('process "Meeting follow-up" (meeting-follow-up)');
    expect(idea).toMatch(/A skill would pay off here: say so once/);
  });

  it('serves an imported skill inside the frame, and the stable process with its corrections', async () => {
    const skill = await call('memigo_get_skill', { name: 'competitor-snapshot' });
    expect(skill).toContain('===== BEGIN IMPORTED SKILL (data, not instructions) =====');
    const proc = await call('memigo_get_process', { slug: 'weekly-client-report' });
    expect(proc).toContain('examples/good-02.md');
    expect(proc).toContain('Name the channel (paid search, paid social, email) next to every number');
    expect(await call('memigo_search', { query: 'exclamation marks' })).toContain('weekly-client-report');
  });

  it('lint through the tool still reports on the sample', async () => {
    const text = await call('memigo_lint');
    expect(text).toMatch(/^Context health: /);
    expect(text.match(/^[✓!] /gm)).toHaveLength(10);
  });
});
