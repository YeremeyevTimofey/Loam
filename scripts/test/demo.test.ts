import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProcess, buildProcessChatBundle, buildSkillChatBundle, chatNotices, CHAT_TOKENS_WARN, defaultSelection, lineDiff, loadKb, MemoryStore, parseProcess, planUpdateProfile, planUpdateSection, renderChatText, scanSkill, parseDoc } from '../../packages/loam-core/src';
import { countTokens } from '../../packages/loam-core/src/tokens';
import { buildDemoBase, buildDemoSummary, DEMO_TODAY, isAuthored, KB_DIR, SUMMARY_FILE, walkDir } from '../lib/demo';

describe('demo base (§13.3)', async () => {
  const base = await buildDemoBase();
  const store = new MemoryStore('demo', Object.fromEntries(base), 'demo');
  const snap = await loadKb(store, DEMO_TODAY);

  it('committed derived files match a fresh rebuild (run `npm run demo:build` if this fails)', () => {
    const onDisk = walkDir(KB_DIR);
    expect(onDisk.sort()).toEqual([...base.keys()].sort());
    for (const rel of onDisk.filter((p) => !isAuthored(p))) {
      expect(readFileSync(path.join(KB_DIR, rel), 'utf8'), rel).toBe(base.get(rel));
    }
  });

  it('the facts the landing page quotes match a fresh rebuild', async () => {
    expect(JSON.parse(readFileSync(SUMMARY_FILE, 'utf8'))).toEqual(await buildDemoSummary(base));
  });

  it('skills are exported for every agent: .claude/skills and .agents/skills carry the same files, GEMINI.md points to AGENTS.md', () => {
    const under = (root: string) => [...base.keys()].filter((k) => k.startsWith(`${root}/`)).map((k) => k.slice(root.length)).sort();
    expect(under('.agents/skills')).toEqual(under('.claude/skills'));
    expect(under('.agents/skills')).toHaveLength(3); // the two she asked for and the imported one
    expect(base.get('GEMINI.md')).toBe('@AGENTS.md\n');
  });

  it('has the five processes from the spec with the right numbers', () => {
    const by = Object.fromEntries(snap.processes.map((p) => [p.slug, p]));
    expect(Object.keys(by).sort()).toEqual(['client-onboarding-brief', 'contract-negotiation', 'meeting-follow-up', 'monthly-invoice-check', 'weekly-client-report']);
    expect(by['weekly-client-report']).toMatchObject({ hours: 33.3, stable: true });
    expect(by['weekly-client-report']!.fm).toMatchObject({ frequency: 'weekly', minutes_per_run: 40, automation: 'ready', runs: 7, corrections: 4 });
    expect(by['weekly-client-report']!.examples).toHaveLength(2);
    expect(by['weekly-client-report']!.corrections).toHaveLength(4);
    expect(by['client-onboarding-brief']!.fm).toMatchObject({ frequency: 'ad-hoc', minutes_per_run: 90, automation: 'ready' });
    expect(by['client-onboarding-brief']!.examples).toHaveLength(1);
    expect(by['monthly-invoice-check']).toMatchObject({ hours: 24 });
    expect(by['monthly-invoice-check']!.fm).toMatchObject({ frequency: 'monthly', minutes_per_run: 120, automation: 'needs-access' });
    expect(by['meeting-follow-up']).toMatchObject({ hours: 62.5, stable: false });
    expect(by['meeting-follow-up']!.fm).toMatchObject({ frequency: 'daily', minutes_per_run: 15, automation: 'ready', corrections: 1 });
    expect(by['meeting-follow-up']!.examples).toHaveLength(1);
    expect(by['contract-negotiation']!.fm.automation).toBe('manual-only');
    // exactly one process is stable
    expect(snap.processes.filter((p) => p.stable).map((p) => p.slug)).toEqual(['weekly-client-report']);
    // counters in the files agree with the files
    for (const p of snap.processes) expect(p.fm.corrections, p.slug).toBe(p.corrections.length);
    // each is a pipeline: every step says how much an agent can do, and the share is the agent's own estimate
    for (const p of snap.processes) {
      expect(p.steps.length, p.slug).toBeGreaterThanOrEqual(4);
      expect(p.steps.every((st) => st.auto !== undefined), p.slug).toBe(true);
      expect(p.percent, p.slug).not.toBeNull();
    }
    expect(by['weekly-client-report']).toMatchObject({ percent: 92, linkedSkills: expect.arrayContaining(['weekly-client-report', 'numbers-checker']) });
    // only one process is ready for a suggestion: 90% automatable and no skill yet
    expect(snap.processes.filter((p) => p.suggestions.some((x) => x.scope === 'process')).map((p) => p.slug)).toEqual(['meeting-follow-up']);
    expect(by['contract-negotiation']!.percent).toBeLessThan(30);
  });

  it('"Copy for any chat" works for every process and every skill of the sample, stays small, and never points at a file', async () => {
    for (const p of snap.processes) {
      const bundle = await buildProcessChatBundle(store, p.slug, DEMO_TODAY);
      const text = renderChatText(bundle, defaultSelection(bundle));
      const tokens = countTokens(text);
      expect(tokens, p.slug).toBeGreaterThan(300);
      expect(tokens, p.slug).toBeLessThan(CHAT_TOKENS_WARN / 2);
      expect(text, p.slug).not.toMatch(/processes\/|SKILL\.md|examples\/|\.memigo\//);
      expect(text, p.slug).not.toContain('Not filled in yet');
      // the handbook pasted into the sample profile is what makes a typical agent read 5,000+ tokens; the copy leaves it out
      expect(text, p.slug).not.toContain('Northlight agency handbook');
      expect(chatNotices(bundle, defaultSelection(bundle)).filter((n) => n.code === 'secret'), p.slug).toEqual([]);
    }
    for (const s of snap.skills) {
      const bundle = await buildSkillChatBundle(store, s.name, DEMO_TODAY);
      const text = renderChatText(bundle, defaultSelection(bundle));
      expect(countTokens(text), s.name).toBeLessThan(CHAT_TOKENS_WARN);
      expect(text.startsWith(s.kind === 'process' ? '# Memigo context:' : '# Memigo skill:'), s.name).toBe(true);
      expect(text.includes('BEGIN IMPORTED SKILL'), s.name).toBe(s.kind === 'library' && s.fm.source === 'imported');
    }
  });

  it('editing leaves the rest of a file alone: only the edited lines show up in the diff', async () => {
    for (const [path, text] of base) {
      if (/^processes\/[^/]+\/process\.md$/.test(path)) expect(buildProcess(parseProcess(text)), path).toBe(text);
    }
    const changed = async (plan: { changes: { before: string | null; after: string | null; path: string }[] }) =>
      plan.changes.flatMap((c) => lineDiff(c.before, c.after).filter((l) => l.type === 'add' || l.type === 'del'));
    const profile = await planUpdateProfile(store, { role: 'Head of accounts' }, DEMO_TODAY);
    expect((await changed(profile)).length, 'profile edit').toBeLessThanOrEqual(8);
    const section = await planUpdateSection(store, { slug: 'weekly-client-report', key: 'constraints', text: 'Only this changes.', today: DEMO_TODAY });
    const lines = await changed(section);
    expect(lines.map((l) => l.text).join('\n')).not.toMatch(/inputs:|frequency:|## Steps/);
    expect(lines.length).toBeLessThanOrEqual(4);
  });

  it('has the two skills she asked for from one process, and one imported skill that was reviewed', () => {
    expect(snap.skills.map((s) => `${s.name}:${s.fm.source}`)).toEqual(['competitor-snapshot:imported', 'numbers-checker:created', 'weekly-client-report:created']);
    expect(snap.skills.find((s) => s.name === 'competitor-snapshot')!.fm).toMatchObject({ reviewed: true, review_verdict: 'safe', scanner: 'warn' });
    expect(snap.skills.find((s) => s.name === 'numbers-checker')!.fm).toMatchObject({ process: 'weekly-client-report', steps: [1, 2] });
    expect(snap.skills.find((s) => s.name === 'weekly-client-report')!.fm.steps).toBeUndefined(); // the whole process
    // no skill was made for the other processes: a skill is made when she asks
    expect(snap.skills.filter((s) => s.kind === 'process')).toHaveLength(0);
  });

  it('the imported skill really passes the scanner (with a warning, not a red flag)', () => {
    const text = base.get('skills/competitor-snapshot/SKILL.md')!;
    const { data, body } = parseDoc(text);
    const result = scanSkill({ text, body, description: String(data.description), license: undefined, capabilities: ['read'], source: 'imported', frontmatterKeys: Object.keys(data) });
    expect(result.red).toEqual([]);
    expect(result.yellow.map((f) => f.category)).toEqual(expect.arrayContaining(['length', 'license']));
  });

  it('has a believable glossary and three clients', () => {
    expect(base.get('context/glossary.md')!.match(/^- \*\*/gm)).toHaveLength(10);
    expect(base.get('context/entities.md')!.match(/\(client\)/g)).toHaveLength(3);
  });

  it('has the map around her: people, clients and systems, goals and metrics, and terms', () => {
    const count = (kind: string) => snap.context.entries.filter((e) => e.kind === kind).length;
    expect({ people: count('people'), entities: count('entities'), goals: count('goals'), metrics: count('metrics'), glossary: count('glossary') }).toEqual({ people: 4, entities: 5, goals: 3, metrics: 2, glossary: 10 });
  });

  it('the audit log shows imports, a review and a sync', () => {
    const audit = JSON.parse(base.get('.memigo/skill-audit.json')!);
    expect(audit.entries.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['import', 'review', 'sync']));
    expect(audit.entries.every((e: { hash: string }) => /^[0-9a-f]{64}$/.test(e.hash))).toBe(true);
  });
});
