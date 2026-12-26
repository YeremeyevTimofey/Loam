import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  loadKb,
  loadSkills,
  parseDoc,
  planAddExample,
  planCreateSkill,
  planDeleteSkill,
  planRecordCorrection,
  planSaveInterview,
  planSyncAgentSkills,
  renderSkillList,
  scanSkill,
  stepsOf,
} from '../src';
import { addSampleSkill, freshBase, ROOT, TODAY } from './helpers';

const manifestTools = new Set((JSON.parse(readFileSync(join(ROOT, 'apps/mcp-server/manifest.json'), 'utf8')) as { tools: { name: string }[] }).tools.map((t) => t.name));

const processes = [
  {
    title: 'Weekly client report',
    frequency: 'weekly',
    minutes_per_run: 40,
    automation: 'ready',
    what: 'A one-page summary of how each client account is doing. It goes out every Friday.',
    steps: ['Pull the numbers', 'Write the report', 'Send it by noon'],
    good: 'Short, with the numbers first.',
    constraints: 'Never promise a date.',
  },
  { title: 'Handle a complaint', frequency: 'ad-hoc', minutes_per_run: 45, runs_per_year: 8, automation: 'manual-only' },
];

async function setup() {
  const store = await freshBase();
  await applyPlan(store, (await planSaveInterview(store, { profile: { name: 'Sarah' }, processes, complete: true } as never, TODAY)).plan);
  return store;
}

describe('a skill is made when the person asks for one', () => {
  it('is not made by the interview', async () => {
    const store = await setup();
    expect((await loadSkills(store)).skills).toEqual([]);
  });

  it('is built from the process: its steps, what good looks like, the rules and the corrections, with no Memigo in the text', async () => {
    const store = await setup();
    await applyPlan(store, await planRecordCorrection(store, { slug: 'weekly-client-report', note: 'Numbers first.', before: 'A good week', after: 'Sessions up 12%', today: TODAY }));
    await applyPlan(store, (await planAddExample(store, { slug: 'weekly-client-report', content: 'Sessions up 12%.\nOne ask: confirm the budget by Friday.', kind: 'good', today: TODAY })).plan);
    const made = await planCreateSkill(store, { process: 'weekly-client-report', today: TODAY });
    await applyPlan(store, made.plan);
    expect(made.path).toBe('skills/weekly-client-report/SKILL.md');
    const { skills } = await loadSkills(store);
    const skill = skills.find((s) => s.name === 'weekly-client-report')!;
    expect(skill.fm).toMatchObject({ source: 'created', capabilities: ['read'], process: 'weekly-client-report' });
    expect(skill.fm.steps).toBeUndefined(); // the whole process
    expect(skill.fm.description).toBe('A one-page summary of how each client account is doing. Use when the user asks for "Weekly client report".');
    for (const part of ['## Steps', '1. Pull the numbers', '3. Send it by noon', '## What a good result looks like', 'Short, with the numbers first.', '## Rules', 'Never promise a date.', '1. Numbers first. Was: "A good week". Should be: "Sessions up 12%".', '## Example of a good result', 'One ask: confirm the budget by Friday.']) {
      expect(skill.body, part).toContain(part);
    }
    // self-contained: no Memigo tools and no paths into the knowledge base, so it works in any agent and in a chat
    expect(skill.body).not.toMatch(/memigo_|processes\/|profile\.md|corrections\.md|examples\//);
  });

  it('takes the description and the instructions the agent wrote, and covers only the steps asked for', async () => {
    const store = await setup();
    const made = await planCreateSkill(store, {
      process: 'weekly-client-report',
      steps: [1, 2],
      name: 'report-drafter',
      description: 'Drafts the weekly client report from the latest numbers. Use when the user asks to write or update the weekly report.',
      instructions: '# Report drafter\n\nAsk for the numbers, then write the report in one page.\n',
      today: TODAY,
    });
    await applyPlan(store, made.plan);
    const skill = (await loadSkills(store)).skills.find((s) => s.name === 'report-drafter')!;
    expect(skill.fm).toMatchObject({ process: 'weekly-client-report', steps: [1, 2], description: expect.stringContaining('Use when the user asks') });
    expect(skill.body.trim()).toBe('# Report drafter\n\nAsk for the numbers, then write the report in one page.');
    // the process points to the skill, on the steps it covers
    const steps = stepsOf((await loadKb(store, TODAY)).processes.find((p) => p.slug === 'weekly-client-report')!.doc);
    expect(steps.map((s) => s.skills)).toEqual([['report-drafter'], ['report-drafter'], []]);
  });

  it('can be several for one process, and a process names the skill that covers all of it', async () => {
    const store = await setup();
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', steps: [1], name: 'number-puller', today: TODAY })).plan);
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', today: TODAY })).plan);
    const p = (await loadKb(store, TODAY)).processes.find((x) => x.slug === 'weekly-client-report')!;
    expect(p.linkedSkills.sort()).toEqual(['number-puller', 'weekly-client-report']);
    expect(p.doc.fm.skills).toEqual(['weekly-client-report']);
    expect(p.steps[0]!.skills).toEqual(['number-puller']);
  });

  it('refuses what would be a mistake, in words the agent can act on', async () => {
    const store = await setup();
    await expect(planCreateSkill(store, { process: 'nope', today: TODAY })).rejects.toThrow(/There is no process "nope".*weekly-client-report/);
    await expect(planCreateSkill(store, { process: 'weekly-client-report', steps: [9], today: TODAY })).rejects.toThrow(/has 3 steps, so there is no step 9/);
    await expect(planCreateSkill(store, { today: TODAY, name: 'blank' })).rejects.toThrow(/needs its instructions/);
    await expect(planCreateSkill(store, { today: TODAY, name: 'blank', instructions: 'Do it.' })).rejects.toThrow(/needs a description/);
    await expect(planCreateSkill(store, { process: 'weekly-client-report', description: 'x'.repeat(1100), today: TODAY })).rejects.toThrow(/longer than 1024/);
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', today: TODAY })).plan);
    await expect(planCreateSkill(store, { process: 'weekly-client-report', today: TODAY })).rejects.toThrow(/already a skill.*replace: true/s);
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', replace: true, today: TODAY })).plan); // changing it on purpose is fine
  });

  it('never overwrites a skill the person imported', async () => {
    const store = await setup();
    await addSampleSkill(store, 'tone-check', 'imported');
    await expect(planCreateSkill(store, { name: 'tone-check', instructions: 'x', description: 'Checks the tone of a draft. Use when asked.', replace: true, today: TODAY })).rejects.toThrow(/imported/);
  });

  it('passes the safety check with nothing flagged, names no Memigo tool, and is copied for agents with only a name and a description', async () => {
    const store = await setup();
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', today: TODAY })).plan);
    const skill = (await loadSkills(store)).skills[0]!;
    const { data, body } = parseDoc(skill.raw);
    const scan = scanSkill({ text: skill.raw, body, description: String(data.description), license: 'MIT', capabilities: ['read'], source: 'created', frontmatterKeys: Object.keys(data) });
    expect(scan.red).toHaveLength(0);
    for (const name of new Set(skill.raw.match(/\bmemigo_[a-z_]+\b/g) ?? [])) expect(manifestTools.has(name), `${name} is not in manifest.json`).toBe(true);
    await applyPlan(store, await planSyncAgentSkills(store));
    for (const root of ['.claude/skills', '.agents/skills']) {
      const copy = parseDoc(await store.readFile(`${root}/memigo-weekly-client-report/SKILL.md`));
      expect(copy.data).toEqual({ name: 'memigo-weekly-client-report', description: skill.fm.description });
    }
  });

  it('is deleted like any skill of the library, and the process stops pointing to it', async () => {
    const store = await setup();
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', steps: [2], name: 'writer', today: TODAY })).plan);
    await applyPlan(store, (await planCreateSkill(store, { process: 'weekly-client-report', today: TODAY })).plan);
    await applyPlan(store, await planDeleteSkill(store, 'writer'));
    await applyPlan(store, await planDeleteSkill(store, 'weekly-client-report'));
    expect((await loadSkills(store)).skills).toEqual([]);
    const p = (await loadKb(store, TODAY)).processes.find((x) => x.slug === 'weekly-client-report')!;
    expect(p.linkedSkills).toEqual([]);
    expect(p.steps.map((s) => s.skills)).toEqual([[], [], []]);
    expect(p.steps.map((s) => s.title)).toEqual(['Pull the numbers', 'Write the report', 'Send it by noon']); // the steps themselves are untouched
  });
});

describe('folders that already hold a starter skill from an older Memigo', () => {
  it('still load it, list it as a starter skill, copy it for agents, and let the person delete it', async () => {
    const store = await freshBase();
    await addSampleSkill(store, 'meeting-summary'); // source: starter, as an older Memigo wrote it
    const { skills, invalid } = await loadSkills(store);
    expect(invalid).toEqual([]);
    expect(skills).toHaveLength(1);
    expect(skills[0]!.fm).toMatchObject({ name: 'meeting-summary', source: 'starter', capabilities: ['read'], reviewed: true, scanner: 'pass' });
    expect(renderSkillList(skills)).toMatch(/- meeting-summary — Turn raw meeting notes .* \[starter; read\]/);
    await applyPlan(store, await planSyncAgentSkills(store));
    expect(await store.exists('.claude/skills/memigo-meeting-summary/SKILL.md')).toBe(true);
    expect(await store.exists('.agents/skills/memigo-meeting-summary/SKILL.md')).toBe(true);
    await applyPlan(store, await planDeleteSkill(store, 'meeting-summary'));
    expect((await loadSkills(store)).skills).toEqual([]);
  });
});
