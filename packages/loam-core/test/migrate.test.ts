import { describe, expect, it } from 'vitest';
import {
  applyPlan, assertAgentNotePath, FILE, isKnowledgeBase, listAgentSkillFiles, loadKb, MemoryStore, migrateBase, needsMigration,
  DEFAULT_INTERVIEW, parseDoc, parseInterview, planSyncAgentSkills, walk, type KbStore,
} from '../src';
import { addSampleSkill, freshBase, TODAY } from './helpers';

/** Today's texts under the old name: what a folder made before the rename says. */
const oldName = (text: string) => text.replaceAll('memigo_', 'loam_').replaceAll('Memigo', 'Loam');

const OLD_COPY = 'processes%2Fa%2Fprocess.md';

/** The files of a base as version 0.1 left them: built with today's code, then renamed back. */
async function oldFiles(): Promise<Record<string, string>> {
  const base = await freshBase();
  await addSampleSkill(base, 'meeting-summary');
  await applyPlan(base, await planSyncAgentSkills(base));
  await base.writeFile('profile.md', (await base.readFile('profile.md')) + '\nMy own line.\n');
  const files: Record<string, string> = {};
  for (const f of await walk(base, '', { includeHistory: true })) {
    const path = f.path.replace(/^\.memigo\//, '.loam/').replace('/skills/memigo-', '/skills/loam-');
    files[path] = (await base.readFile(f.path)).replace('name: memigo-', 'name: loam-');
  }
  files['README.md'] = files['README.md']!.replaceAll('`.memigo/', '`.loam/').replace('`memigo-`', '`loam-`');
  for (const path of ['README.md', 'AGENTS.md', '.loam/interview.json']) files[path] = oldName(files[path]!);
  files['README.md'] += '\nMy folder: ~/Documents/Loam/notes\n';
  files['processes/a/SKILL.md'] = '---\nname: a\nsource: generated\n---\n\nCall `loam_get_context` first.\n';
  files['skills/from-outside/SKILL.md'] = '---\nname: from-outside\nsource: imported\n---\n\nMentions loam_search.\n';
  files[`.loam/history/20261001T101010123Z-${OLD_COPY}`] = 'an older process';
  files['.loam/history/20261001T101010124Z-.loam%2Finterview.json'] = '{"old":true}';
  files['.loam/index.sqlite'] = 'binary';
  files['.loam/index.sqlite-wal'] = 'binary';
  files['.claude/skills/loam-of-my-own/SKILL.md'] = 'written by the person';
  files['.claude/skills/mine/SKILL.md'] = 'written by the person';
  return files;
}
const open = (files: Record<string, string>) => new MemoryStore('old', files, 'fs');
const dump = async (store: KbStore) => {
  const out: Record<string, string> = {};
  for (const f of await walk(store, '', { includeHistory: true })) out[f.path] = await store.readFile(f.path);
  return out;
};

describe('moving a base from .loam to .memigo', () => {
  it('recognises an old base, a new one and an empty folder', async () => {
    const old = open(await oldFiles());
    expect([await needsMigration(old), await isKnowledgeBase(old)]).toEqual([true, false]);
    expect(await needsMigration(await freshBase())).toBe(false);
    expect(await needsMigration(open({}))).toBe(false);
  });

  it('copies everything but the search index, and leaves the old folder exactly as it was', async () => {
    const files = await oldFiles();
    const store = open(files);
    await migrateBase(store);
    expect([await needsMigration(store), await isKnowledgeBase(store)]).toEqual([false, true]);
    const after = await dump(store);
    for (const [path, text] of Object.entries(files)) if (path.startsWith('.loam/')) expect(after[path], path).toBe(text);
    expect(after[FILE.state]).toBe(files['.loam/state.json']);
    expect(Object.keys(after).filter((p) => p.startsWith('.memigo/index'))).toEqual([]);
    expect(after['profile.md']).toBe(files['profile.md']);
    expect(after['README.md']).toContain('`.memigo/`');
    expect(after['README.md']).not.toMatch(/`\.loam|`loam-`/);
    expect((await loadKb(store, TODAY)).skills.map((s) => s.name)).toEqual(['meeting-summary']);
  });

  it('brings every text an agent follows up to the new tool names, and keeps the old texts in the history', async () => {
    const files = await oldFiles();
    const store = open(files);
    await migrateBase(store);
    const after = await dump(store);
    expect(files['AGENTS.md']).toContain('loam_find_skill');
    for (const path of ['AGENTS.md', 'README.md', FILE.interview, 'processes/a/SKILL.md']) expect(after[path], path).not.toMatch(/loam_/);
    expect(after['AGENTS.md']).toContain('memigo_find_skill');
    expect(after['processes/a/SKILL.md']).toContain('memigo_get_context');
    expect(parseInterview(after[FILE.interview]!)).toEqual(DEFAULT_INTERVIEW);
    expect(after['README.md']).toContain('Run my Memigo onboarding interview');
    expect(after['README.md'], 'a folder name in a path is not the product').toContain('~/Documents/Loam/notes');
    expect(after['skills/from-outside/SKILL.md'], 'an imported skill is someone else’s text').toBe(files['skills/from-outside/SKILL.md']);
    const kept = (await store.listHistory()).map((h) => h.originalPath);
    for (const path of ['AGENTS.md', 'README.md', FILE.interview]) expect(kept).toContain(path);
  });

  it('keeps an interview script the person changed, only with the new tool names', async () => {
    const files = await oldFiles();
    const script = JSON.parse(files['.loam/interview.json']!) as { version: number; rules: string[] };
    files['.loam/interview.json'] = JSON.stringify({ ...script, version: 4, rules: ['My own rule.', 'Then loam_save_interview.'] });
    const store = open(files);
    await migrateBase(store);
    const now = parseInterview(await store.readFile(FILE.interview));
    expect([now.version, now.rules]).toEqual([4, ['My own rule.', 'Then memigo_save_interview.']]);
  });

  it('keeps the history usable: old copies are listed and restore to the place they are now', async () => {
    const store = open(await oldFiles());
    await migrateBase(store);
    const history = await store.listHistory();
    const process = history.find((h) => h.originalPath === 'processes/a/process.md')!;
    await store.restore(process);
    expect(await store.readFile('processes/a/process.md')).toBe('an older process');
    expect(history.some((h) => h.originalPath === FILE.interview)).toBe(true);
    expect(history.some((h) => h.originalPath.startsWith('.loam/'))).toBe(false);
  });

  it('renames the skill copies for agents and touches no other skill folder', async () => {
    const store = open(await oldFiles());
    await migrateBase(store);
    expect((await listAgentSkillFiles(store)).sort()).toEqual(['.agents/skills/memigo-meeting-summary/SKILL.md', '.claude/skills/memigo-meeting-summary/SKILL.md']);
    expect(parseDoc(await store.readFile('.claude/skills/memigo-meeting-summary/SKILL.md')).data.name).toBe('memigo-meeting-summary');
    for (const root of ['.claude', '.agents']) expect(await store.exists(`${root}/skills/loam-meeting-summary/SKILL.md`)).toBe(false);
    expect((await store.listHistory()).some((h) => h.originalPath === '.claude/skills/loam-meeting-summary/SKILL.md')).toBe(true);
    for (const own of ['loam-of-my-own', 'mine']) expect(await store.readFile(`.claude/skills/${own}/SKILL.md`)).toBe('written by the person');
  });

  it('does nothing the second time', async () => {
    const store = open(await oldFiles());
    await migrateBase(store);
    const once = await dump(store);
    expect(await migrateBase(store)).toEqual({ copied: 0 });
    expect(await dump(store)).toEqual(once);
  });

  it('can be stopped at any write and finished later', async () => {
    const files = await oldFiles();
    class Stops extends MemoryStore {
      left = Infinity;
      protected override async rawWrite(path: string, content: string): Promise<void> {
        if (this.left-- <= 0) throw new Error('disk full');
        return super.rawWrite(path, content);
      }
    }
    let stopped = 0;
    for (let writes = 0; ; writes++) {
      const store = new Stops('old', files, 'fs');
      store.left = writes;
      const failed = await migrateBase(store).then(() => false, () => true);
      if (!failed) break;
      stopped++;
      expect(await needsMigration(store), `stopped after ${writes} writes`).toBe(true);
      store.left = Infinity;
      await migrateBase(store);
      const after = await dump(store);
      expect(after[FILE.state]).toBe(files['.loam/state.json']);
      expect(after[`.memigo/history/20261001T101010123Z-${OLD_COPY}`]).toBe('an older process');
      expect(after['profile.md']).toBe(files['profile.md']);
      expect(after['.claude/skills/loam-meeting-summary/SKILL.md']).toBeUndefined();
    }
    expect(stopped).toBeGreaterThan(5);
  });

  it('keeps agents out of both service folders', () => {
    for (const path of ['.loam/notes.md', '.loam/history/x.md', '.memigo/notes.md']) expect(() => assertAgentNotePath(path)).toThrow(/belongs to/);
  });
});
