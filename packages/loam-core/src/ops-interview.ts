import { z } from 'zod';
import { AUTOMATIONS, FILE, FREQUENCIES, SKILL_OFFER_PERCENT, STEP_AUTOS } from './constants';
import { CONTEXT_FILE, contextFileMd, contextLines, ContextEntryInput, type ContextKind } from './context';
import { DEFAULT_INTERVIEW, defaultInterviewJson, parseInterview } from './interview';
import { loadProcess, loadState } from './kb';
import { newPlan, mergePlans, readOrNull, stage, type Plan } from './plan';
import { planUpdateProfile } from './ops-process';
import { automationPercent, buildProcess, emptyCorrections, getSection, parseCorrections, parseSteps, renderSteps, setSection, type PipelineStep, type ProcessDoc, type SectionKey } from './process';
import { isSlug, slugify } from './paths';
import { annualHours } from './scoring';
import type { ProcessFrontmatter } from './schema';
import { exampleInfo, generateProcessSkill, sortExamples } from './skillgen';
import { ENTITIES_TEMPLATE, entitiesMd, GLOSSARY_TEMPLATE, glossaryMd } from './templates';
import { LoamError, type KbStore } from './types';
import { walk } from './walk';

/** A step: plain text, or an object when the agent can say how much of it an agent can do. */
export const StepInput = z.union([
  z.string().min(1),
  z.object({
    title: z.string().min(1),
    auto: z.enum(STEP_AUTOS).optional().describe('manual: only the person can do it. partial: the agent helps. auto: the agent can do it.'),
    idea: z.string().optional().describe('Only when a skill would clearly help at this step: one short sentence on how (for example "Same structure every time; saves ~30 min a week")'),
  }),
]);
export type StepInput = z.infer<typeof StepInput>;

export const InterviewProcessInput = z.object({
  title: z.string().min(1).describe('Name of the process, e.g. "Weekly client report"'),
  slug: z.string().optional().describe('Folder name: lowercase latin letters, digits, hyphens. Derived from the title if omitted'),
  frequency: z.enum(FREQUENCIES),
  minutes_per_run: z.number().positive().describe('Minutes one run takes the user today'),
  automation: z.enum(AUTOMATIONS),
  runs_per_year: z.number().nonnegative().optional().describe('Only for ad-hoc: how many times a year it happens'),
  inputs: z.array(z.string()).default([]),
  output: z.string().default('document'),
  what: z.string().default('').describe('What we do: two or three sentences'),
  steps: z.array(StepInput).default([]).describe('The pipeline: the steps in order. A step you made up (the user neither said nor did it) ends with " (guess)"'),
  automation_percent: z.number().min(0).max(100).optional().describe('Your estimate of how much of the whole process an agent can do, 0-100'),
  good: z.string().default('').describe('What a good result looks like'),
  constraints: z.string().default(''),
  takes: z.string().default('').describe('What automating it takes: access, human review, risk of error'),
});
export type InterviewProcessInput = z.infer<typeof InterviewProcessInput>;

export const InterviewInput = z.object({
  profile: z.object({
    name: z.string().default(''),
    role: z.string().default(''),
    company: z.string().default(''),
    industry: z.string().default(''),
    tools: z.array(z.string()).default([]),
    context: z.string().optional().describe('Working context: who they deal with, how the work is organised'),
    style: z.string().optional().describe('Style and tone they use'),
    quality: z.string().optional().describe('What good work looks like to them'),
  }),
  processes: z.array(InterviewProcessInput).default([]),
  people: z.array(ContextEntryInput).default([]).describe('Colleagues, managers and client contacts the user named: name, how they relate to the user (kind), and what to keep in mind (notes)'),
  goals: z.array(ContextEntryInput).default([]).describe('What the user is working towards or must get done, with the date if they gave one (in notes)'),
  metrics: z.array(ContextEntryInput).default([]).describe('Numbers the user is measured on or watches: name, and the target and where to find it (in notes)'),
  glossary: z.array(z.object({ term: z.string(), meaning: z.string() })).default([]),
  entities: z.array(z.object({ name: z.string(), kind: z.string().default('other'), notes: z.string().default('') })).default([]).describe('Clients, projects and systems that come up by name (not people: those go in people)'),
  stage: z.string().optional().describe('Last interview stage completed, so the interview can be resumed'),
  complete: z.boolean().default(false).describe('True on the final save, after the user confirmed the process map'),
});
export type InterviewInput = z.infer<typeof InterviewInput>;

export interface SavedProcess {
  slug: string;
  title: string;
  created: boolean;
  hours: number | null;
  automation: ProcessFrontmatter['automation'];
  /** How much of it an agent can do, when known. */
  percent: number | null;
  steps: number;
}

const ITEM = /^- \*\*(.+?)\*\*/;

/** Adds items to a glossary/entities file without losing anything the user wrote there. */
function mergeList(existing: string | null, template: string, items: string[], keyOf: (line: string) => string, render: () => string): string {
  if (existing === null || existing === template) return render();
  const have = new Set(existing.split('\n').map((l) => ITEM.exec(l)?.[1]?.toLowerCase()).filter(Boolean));
  const fresh = items.filter((line) => !have.has(keyOf(line).toLowerCase()));
  if (fresh.length === 0) return existing;
  const base = existing.replace(/\n*_Not filled in yet\._\n*/g, '\n').trimEnd();
  return `${base}\n${fresh.join('\n')}\n`;
}

/** The folder name of a process: the one asked for if it is valid, otherwise made from the title. */
export const processSlug = (item: { title: string; slug?: string }): string => (item.slug && isSlug(item.slug) ? item.slug : slugify(item.title) || 'process');

// a step is the same step after the person confirms it and the " (guess)" mark is dropped
const norm = (t: string) => t.toLowerCase().replace(/\s*\(guess\)\s*$/, '').replace(/\s+/g, ' ').trim();

/** The steps the agent sent, with what is already known about steps of the same name (skill links, ideas, levels) kept. */
export function mergeSteps(old: PipelineStep[], incoming: StepInput[]): PipelineStep[] {
  return incoming.map((raw) => {
    const given: { title: string; auto?: PipelineStep['auto']; idea?: string } =
      typeof raw === 'string' ? { title: raw.replace(/^\s*\d+[.)]\s*/, '').trim() } : { ...raw, title: raw.title.trim() };
    const parsed = parseSteps(given.title)[0];
    const title = parsed?.title ?? given.title;
    const before = old.find((s) => norm(s.title) === norm(title));
    const auto = given.auto ?? parsed?.auto ?? before?.auto;
    const idea = given.idea ?? parsed?.idea ?? before?.idea;
    return { title, ...(auto ? { auto } : {}), skills: [...new Set([...(before?.skills ?? []), ...(parsed?.skills ?? [])])], ...(idea ? { idea } : {}) };
  });
}

/**
 * One process as a plan: its description, its pipeline of steps and empty corrections. A process with the same folder name is
 * updated: what the plan does not mention is kept, and so are its runs, corrections, examples and skill links. No skill is
 * made here: a skill is made only when the person asks for one. `taken` holds the names already used in the same plan, so two
 * processes with one title in one interview get different folders.
 */
export async function planUpsertProcess(
  store: KbStore,
  item: InterviewProcessInput,
  today: string,
  taken: Set<string> = new Set(),
): Promise<{ plan: Plan; saved: SavedProcess }> {
  const plan = newPlan();
  let slug = processSlug(item);
  const base = slug;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  taken.add(slug);

  const path = `processes/${slug}/process.md`;
  const exists = await store.exists(path);
  let doc: ProcessDoc;
  if (exists) {
    const old = await loadProcess(store, slug, today);
    doc = { ...old.doc, fm: { ...old.fm } };
  } else {
    doc = {
      fm: { type: 'process', slug, title: item.title, frequency: item.frequency, minutes_per_run: item.minutes_per_run, automation: item.automation, inputs: [], output: 'document', runs: 0, corrections: 0, skills: [], updated: today },
      sections: [],
    };
  }
  doc.fm = {
    ...doc.fm,
    title: item.title,
    frequency: item.frequency,
    minutes_per_run: item.minutes_per_run,
    automation: item.automation,
    inputs: item.inputs.length ? item.inputs : doc.fm.inputs,
    output: item.output || doc.fm.output,
    updated: today,
  };
  if (item.frequency === 'ad-hoc' && item.runs_per_year !== undefined) doc.fm.runs_per_year = item.runs_per_year;
  if (item.frequency !== 'ad-hoc') delete doc.fm.runs_per_year;
  if (item.automation_percent !== undefined) doc.fm.automation_percent = Math.round(item.automation_percent);

  const text: Record<SectionKey, string> = {
    what: item.what,
    steps: item.steps.length ? renderSteps(mergeSteps(parseSteps(getSection(doc, 'steps')), item.steps)) : '',
    good: item.good,
    constraints: item.constraints,
    takes: item.takes,
  };
  for (const key of Object.keys(text) as SectionKey[]) {
    if (text[key].trim()) doc = setSection(doc, key, text[key]);
  }

  await stage(plan, store, path, buildProcess(doc), `${exists ? 'Update' : 'Add'} process "${item.title}"`);
  const corrPath = `processes/${slug}/corrections.md`;
  const corrExisting = await readOrNull(store, corrPath);
  if (corrExisting === null) await stage(plan, store, corrPath, emptyCorrections(item.title));
  // Processes made by older versions of Memigo have a skill built from them; keep that one in step.
  if (await store.exists(`processes/${slug}/SKILL.md`)) {
    const examples = sortExamples((await walk(store, `processes/${slug}/examples`)).map((f) => exampleInfo(f.path)));
    await stage(plan, store, `processes/${slug}/SKILL.md`, generateProcessSkill({ doc, corrections: parseCorrections(corrExisting ?? ''), examples, today }), `Rebuild the skill for "${item.title}"`);
  }
  if (item.frequency === 'ad-hoc' && item.runs_per_year === undefined) {
    plan.notes.push(`"${item.title}" is ad-hoc without runs_per_year, so its hours per year are unknown.`);
  }
  return {
    plan,
    saved: { slug, title: item.title, created: !exists, hours: annualHours(doc.fm), automation: doc.fm.automation, percent: automationPercent(doc), steps: parseSteps(getSection(doc, 'steps')).length },
  };
}

/**
 * What the agent tells the person about processes and skills, right after the interview. Skills are not built by the interview:
 * they are made when the person asks, and the agent only suggests one now and then. The names and numbers are the real ones.
 */
export function skillsIntroForAgent(saved: { title: string; hours: number | null; percent: number | null }[]): string {
  const ready = saved.filter((p) => p.percent !== null && p.percent >= SKILL_OFFER_PERCENT).sort((a, b) => (b.hours ?? 0) - (a.hours ?? 0));
  const offer =
    ready.length === 0
      ? '- None of the processes is automatable enough yet to be worth a skill. Do not suggest one now.'
      : `- ${ready.map((p) => `"${p.title}" (about ${p.percent}% automatable${p.hours === null ? '' : `, ~${p.hours} h/year`})`).join(' and ')} would suit a skill. Offer it once, in one sentence, and make it only if they say yes.`;
  return [
    'When you explain processes and skills, say it in three or four short sentences, without jargon:',
    '- A process is a regular piece of their work, broken into steps. They see each one as a pipeline in the Memigo app, and it grows as you work together.',
    '- A skill is a saved how-to that an agent reads before it does that kind of work, so they never explain it again. A skill is made only when they ask for it, for a whole process or for one step. It works in other agents too: they can download it on the Skills screen.',
    offer,
    '- They can say: "make a skill for …", "find a skill for …", or bring one someone else made (on the Skills screen or pasted to you). The scan points out anything risky and they decide.',
  ].join('\n');
}

/** The same fields as one interview process: the agent adds or changes ONE process while they work together. */
export const AddProcessInput = InterviewProcessInput;
export type AddProcessInput = z.infer<typeof AddProcessInput>;

/**
 * Adds or updates ONE process after the interview, without touching the interview's progress. A process with this name is
 * updated: fields that are not given are kept, and so are its runs, corrections, examples and skill links.
 */
export async function planAddProcess(store: KbStore, rawInput: AddProcessInput, today: string): Promise<{ plan: Plan; saved: SavedProcess }> {
  return planUpsertProcess(store, AddProcessInput.parse(rawInput), today);
}

export async function planSaveInterview(
  store: KbStore,
  rawInput: InterviewInput,
  today: string,
): Promise<{ plan: Plan; saved: SavedProcess[] }> {
  const input = InterviewInput.parse(rawInput);
  const plans: Plan[] = [];
  const saved: SavedProcess[] = [];
  const used = new Set<string>();

  // Profile (+ owner line in AGENTS.md)
  const p = input.profile;
  plans.push(
    await planUpdateProfile(
      store,
      {
        ...(p.name ? { name: p.name } : {}),
        ...(p.role ? { role: p.role } : {}),
        ...(p.company ? { company: p.company } : {}),
        ...(p.industry ? { industry: p.industry } : {}),
        ...(p.tools.length ? { tools: p.tools } : {}),
        ...(p.context ? { context: p.context } : {}),
        ...(p.style ? { style: p.style } : {}),
        ...(p.quality ? { quality: p.quality } : {}),
      },
      today,
    ),
  );

  // Processes
  let processPlan = newPlan();
  for (const item of input.processes) {
    const one = await planUpsertProcess(store, item, today, used);
    processPlan = mergePlans(processPlan, one.plan);
    saved.push(one.saved);
  }
  plans.push(processPlan);

  // Glossary and entities
  const glossaryPlan = newPlan();
  if (input.glossary.length) {
    const lines = input.glossary.map((g) => `- **${g.term.trim()}** — ${g.meaning.trim().replace(/\s+/g, ' ')}`);
    const next = mergeList(await readOrNull(store, FILE.glossary), GLOSSARY_TEMPLATE, lines, (l) => ITEM.exec(l)?.[1] ?? l, () => glossaryMd(input.glossary));
    await stage(glossaryPlan, store, FILE.glossary, next, 'Add glossary terms');
  }
  if (input.entities.length) {
    const lines = input.entities.map((e) => `- **${e.name.trim()}** (${e.kind.trim() || 'other'}) — ${e.notes.trim().replace(/\s+/g, ' ')}`);
    const next = mergeList(await readOrNull(store, FILE.entities), ENTITIES_TEMPLATE, lines, (l) => ITEM.exec(l)?.[1] ?? l, () => entitiesMd(input.entities));
    await stage(glossaryPlan, store, FILE.entities, next, 'Add clients, projects and systems');
  }
  // People, goals and metrics: one line each in their own file, which is created by the first entry
  const contextPlan = newPlan();
  const stageContext = async (kind: ContextKind, items: ContextEntryInput[], reason: string) => {
    if (items.length === 0) return;
    const lines = contextLines(kind, items);
    const next = mergeList(await readOrNull(store, CONTEXT_FILE[kind]), '', lines, (l) => ITEM.exec(l)?.[1] ?? l, () => contextFileMd(kind, lines));
    await stage(contextPlan, store, CONTEXT_FILE[kind], next, reason);
  };
  await stageContext('people', input.people, 'Add the people around the user');
  await stageContext('goals', input.goals, 'Add goals');
  await stageContext('metrics', input.metrics, 'Add metrics');
  plans.push(glossaryPlan, contextPlan);

  // Progress
  const statePlan = newPlan();
  const state = (await loadState(store)) ?? { schema_version: 1, created: today, interview: { status: 'not_started' as const } };
  const script = await readOrNull(store, FILE.interview);
  let scriptVersion: number = DEFAULT_INTERVIEW.version;
  try {
    if (script) scriptVersion = parseInterview(script).version;
  } catch {
    /* keep default */
  }
  state.interview = {
    status: input.complete ? 'complete' : 'in_progress',
    stage: input.stage ?? (input.complete ? 'summary' : state.interview.stage),
    script_version: scriptVersion,
    updated: today,
  };
  await stage(statePlan, store, FILE.state, `${JSON.stringify(state, null, 2)}\n`);
  plans.push(statePlan);

  return { plan: mergePlans(...plans), saved };
}

/** Replaces .memigo/interview.json with the version bundled with the app. */
export async function planUpdateInterviewScript(store: KbStore): Promise<Plan> {
  const plan = newPlan();
  await stage(plan, store, FILE.interview, defaultInterviewJson(), 'Update the interview script');
  return plan;
}

