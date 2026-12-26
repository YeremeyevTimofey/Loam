import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  agentsMd,
  applyPlan,
  CLAUDE_MD,
  DEFAULT_INTERVIEW,
  defaultInterviewJson,
  GEMINI_MD,
  loadKb,
  MemoryStore,
  planCreateSkill,
  planSyncAgentSkills,
  README_MD,
  type AuditEntry,
} from '../../packages/loam-core/src';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const KB_DIR = path.join(REPO, 'apps/web/src/demo-data/kb');
export const DEMO_TODAY = '2026-10-11';
/** Facts about the sample for the landing page (kept outside kb/ so it is not loaded into the demo store). */
export const SUMMARY_FILE = path.join(REPO, 'apps/web/src/demo-data/summary.json');

/** Files written by people. Everything else under kb/ is derived from these by the core code. */
const AUTHORED = [
  /^profile\.md$/,
  /^context\/(glossary|entities|people|goals|metrics)\.md$/,
  /^skills\/competitor-snapshot\/SKILL\.md$/,
  /^processes\/[^/]+\/(process|corrections)\.md$/,
  /^processes\/[^/]+\/examples\/[^/]+$/,
];
export const isAuthored = (rel: string) => AUTHORED.some((re) => re.test(rel));

export function walkDir(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walkDir(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** Rebuilds the whole sample base from the authored files. Returns path → content. */
export async function buildDemoBase(): Promise<Map<string, string>> {
  const store = new MemoryStore('demo', {}, 'fs');
  await store.init();
  for (const rel of walkDir(KB_DIR).filter(isAuthored)) {
    await store.writeFile(rel, readFileSync(path.join(KB_DIR, rel), 'utf8'));
  }

  await store.writeFile('README.md', README_MD);
  await store.writeFile('CLAUDE.md', CLAUDE_MD);
  await store.writeFile('GEMINI.md', GEMINI_MD);
  await store.writeFile('AGENTS.md', agentsMd({ name: 'Sarah Chen', role: 'Account manager' }));
  await store.writeFile('.memigo/interview.json', defaultInterviewJson());
  await store.writeFile(
    '.memigo/state.json',
    `${JSON.stringify({ schema_version: 1, created: '2026-08-10', interview: { status: 'complete', stage: 'summary', script_version: DEFAULT_INTERVIEW.version, updated: '2026-08-12' } }, null, 2)}\n`,
  );

  const audit: AuditEntry[] = [];

  // Sarah asked her agent for two skills out of one process: one for all of it, one for its first two steps.
  await applyPlan(
    store,
    (
      await planCreateSkill(store, {
        process: 'weekly-client-report',
        description: 'Writes the one-page weekly report for a client: numbers first, each one with its channel, one ask with a date. Use when the user asks for the weekly client report.',
        today: '2026-09-24',
      })
    ).plan,
  );
  await applyPlan(
    store,
    (
      await planCreateSkill(store, {
        process: 'weekly-client-report',
        steps: [1, 2],
        name: 'numbers-checker',
        description: 'Pulls last week\'s numbers for a client, split by channel, and checks them against the HubSpot export. Use when starting the weekly client report or when a number looks wrong.',
        instructions:
          '# Numbers checker\n\nAsk for the client and the week. Take the numbers from the Looker Studio dashboard, split by channel, then check leads and deals against the HubSpot export.\n\nReport what matches and what does not, one line each, with both figures. Never round a figure and never fill a gap with a guess: say it is missing.\n',
        today: '2026-09-24',
      })
    ).plan,
  );

  // The imported skill arrived from a file, was scanned (long, so a warning) and then reviewed by the agent.
  const imported = readFileSync(path.join(KB_DIR, 'skills/competitor-snapshot/SKILL.md'), 'utf8');
  const { sha256Hex } = await import('../../packages/loam-core/src');
  const hash = await sha256Hex(imported);
  audit.push(
    { time: '2026-09-22T15:40:00.000Z', action: 'import', skill: 'competitor-snapshot', source: 'imported', scanner: 'warn', verdict: null, hash, detail: 'origin: file' },
    { time: '2026-09-22T15:52:00.000Z', action: 'review', skill: 'competitor-snapshot', source: 'imported', scanner: 'warn', verdict: 'safe', hash, detail: 'No suspicious instructions found' },
  );

  const sync = await planSyncAgentSkills(store);
  await applyPlan(store, { ...sync, audit: [] });
  audit.push(...sync.audit.map((e) => ({ ...e, time: '2026-09-22T15:53:00.000Z' })));
  audit.sort((a, b) => a.time.localeCompare(b.time));
  await store.writeFile('.memigo/skill-audit.json', `${JSON.stringify({ version: 1, entries: audit }, null, 2)}\n`);

  const out = new Map<string, string>();
  for (const p of store.paths()) {
    if (p.startsWith('.memigo/history/')) continue;
    out.set(p, await store.readFile(p));
  }
  return out;
}

/** What the landing page says about Sarah. Derived from the sample base, so the page cannot drift from the product. */
export async function buildDemoSummary(base: Map<string, string>) {
  const store = new MemoryStore('demo', Object.fromEntries(base), 'demo');
  const snap = await loadKb(store, DEMO_TODAY);
  const fm = snap.profile!.fm;
  const weekly = snap.processes.find((p) => p.stable) ?? snap.processes[0]!;
  const titles = new Map(snap.processes.map((p) => [p.slug, p.fm.title]));
  const countOf = (kind: string) => snap.context.entries.filter((e) => e.kind === kind).length;
  return {
    persona: { name: fm.name, role: fm.role, company: fm.company, industry: fm.industry, tools: fm.tools },
    numbers: {
      processCount: snap.processes.length,
      totalHours: Math.round(snap.processes.reduce((sum, p) => sum + (p.hours ?? 0), 0)),
      skillIdeas: snap.processes.filter((p) => p.suggestions.some((x) => x.scope === 'process')).length,
    },
    map: { people: countOf('people'), places: countOf('entities'), goals: countOf('goals') + countOf('metrics'), terms: countOf('glossary') },
    processes: snap.processes.map((p) => ({
      slug: p.slug,
      title: p.fm.title,
      frequency: p.fm.frequency,
      minutes: p.fm.minutes_per_run,
      hours: p.hours,
      percent: p.percent,
      steps: p.steps.map((st) => st.auto ?? null),
      runs: p.fm.runs,
      corrections: p.fm.corrections,
      stable: p.stable,
      examples: p.examples.length,
      skills: p.linkedSkills,
      skillIdea: p.suggestions.some((x) => x.scope === 'process'),
    })),
    learning: {
      slug: weekly.slug,
      title: weekly.fm.title,
      runs: weekly.fm.runs,
      stable: weekly.stable,
      corrections: [...weekly.corrections].reverse().map((c) => ({ date: c.date, run: c.run, note: c.note, was: c.was ?? null, should: c.should ?? null })),
    },
    skills: snap.skills.map((s) => ({
      name: s.name,
      source: s.fm.source,
      description: s.fm.description,
      scanner: s.fm.scanner ?? null,
      reviewed: s.fm.reviewed,
      verdict: s.fm.review_verdict ?? null,
      from: s.fm.process ? (titles.get(s.fm.process) ?? null) : null,
      steps: s.fm.steps ?? null,
    })),
    safety: { reviews: snap.audit.filter((e) => e.action === 'review').length },
  };
}
