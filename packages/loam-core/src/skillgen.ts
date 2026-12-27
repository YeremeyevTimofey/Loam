import { BUDGET_WORDS, MAX_SKILL_RULES, NO_INVENTING } from './constants';
import { countWords } from './frontmatter';
import { getSection, parseSteps, type Correction, type PipelineStep, type ProcessDoc } from './process';
import { buildSkill } from './skills';
import type { SkillFrontmatter } from './schema';

export interface ExampleInfo {
  /** File name, e.g. good-02.md */
  name: string;
  path: string;
  kind: 'good' | 'bad';
  /** Number in the file name (good-02 → 2); 0 when absent. */
  n: number;
}

/** good-01.md / bad-02.md → info. Other .md files in examples/ count as good examples. */
export function exampleInfo(path: string): ExampleInfo {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const m = /^(good|bad)-(\d+)/i.exec(name);
  return { name, path, kind: m?.[1]?.toLowerCase() === 'bad' ? 'bad' : 'good', n: m?.[2] ? Number(m[2]) : 0 };
}

/** Newest first: highest number, then name. */
export const sortExamples = (examples: ExampleInfo[]): ExampleInfo[] =>
  [...examples].sort((a, b) => b.n - a.n || b.name.localeCompare(a.name));

const quote = (s: string, n = 200) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** Newest first, dropping repeats of the same rule. The order a person's corrections are applied in. */
export function newestFirstUnique(corrections: Correction[]): Correction[] {
  const seen = new Set<string>();
  return [...corrections]
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
    .filter((c) => {
      const key = c.note.toLowerCase().replace(/\s+/g, ' ').trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function ruleText(c: Correction): string {
  const extra = c.was && c.should ? ` Was: "${quote(c.was)}". Should be: "${quote(c.should)}".` : '';
  return `${c.note.replace(/\s+/g, ' ').trim()}${extra}`;
}

/** Deterministic SKILL.md for a process (§10): no model involved, same input → same output. */
export function generateProcessSkill(input: {
  doc: ProcessDoc;
  corrections: Correction[];
  examples: ExampleInfo[];
  today: string;
}): string {
  const { doc, corrections, today } = input;
  const slug = doc.fm.slug;
  const examples = sortExamples(input.examples);
  const newestGood = examples.find((e) => e.kind === 'good');

  const rules = newestFirstUnique(corrections).slice(0, MAX_SKILL_RULES);

  const fm: SkillFrontmatter = {
    name: slug,
    description: `Produce "${doc.fm.title}" the way this user wants it, using their examples and corrections.`,
    source: 'generated',
    capabilities: ['read'],
    reviewed: false,
    updated: today,
  };

  const build = (ruleCount: number): string => {
    const what = getSection(doc, 'what');
    const steps = parseSteps(getSection(doc, 'steps')).map((st) => st.title);
    const good = getSection(doc, 'good');
    const constraints = getSection(doc, 'constraints');
    const parts: string[] = [`# ${doc.fm.title}`];
    if (what) parts.push(what);
    parts.push(
      [
        '## Before you write',
        '',
        newestGood
          ? `1. Read the newest good example, \`${newestGood.path}\`, and match its structure, length and tone.`
          : `1. There is no example yet in \`processes/${slug}/examples/\`. Ask the user for one if the result matters.`,
        `2. Read \`processes/${slug}/corrections.md\`. Corrections override everything else, including the example.`,
        '3. Take tone and constraints from `profile.md`. For the people, clients, goals and terms the task involves, call `memigo_get_context` with the task text.',
      ].join('\n'),
    );
    if (steps.length) parts.push(['## Steps', '', ...steps.map((s, i) => `${i + 1}. ${s}`)].join('\n'));
    if (good) parts.push(`## What a good result looks like\n\n${good}`);
    if (constraints) parts.push(`## Constraints\n\n${constraints}`);
    const used = rules.slice(0, ruleCount);
    parts.push(
      [
        '## Rules from corrections (newest first)',
        '',
        ...(used.length
          ? used.map((c, i) => `${i + 1}. ${ruleText(c)}`)
          : ['No corrections yet. After the first run, ask the user whether anything should change.']),
        ...(rules.length > used.length ? ['', `Older corrections are in \`processes/${slug}/corrections.md\`.`] : []),
      ].join('\n'),
    );
    if (examples.length) {
      parts.push(
        [
          '## Examples',
          '',
          ...examples.map((e, i) => `- \`${e.path}\` — ${e.kind === 'bad' ? 'what to avoid' : i === 0 || e === newestGood ? 'good example (newest)' : 'good example'}`),
        ].join('\n'),
      );
    }
    parts.push(`## Do not\n\n${NO_INVENTING}`);
    return buildSkill(fm, parts.join('\n\n'));
  };

  // Keep the skill inside its word budget by dropping the oldest rules first.
  let count = rules.length;
  let text = build(count);
  while (count > 5 && countWords(text) > BUDGET_WORDS.skill) text = build(--count);
  return text;
}

// ---------------------------------------------------------------- skills created on the person's command

const firstSentence = (text: string): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  const m = /^(.+?[.!?])(?:\s|$)/.exec(one);
  return (m?.[1] ?? one).slice(0, 220);
};

/** Example texts are copied into the skill only when short, so the skill stays small and travels as one file. */
const MAX_EXAMPLE_WORDS = 150;

/**
 * The body of a skill built from a process (or from some of its steps). It stands on its own: no Memigo tools, no paths into the
 * knowledge base, so the same text works in any agent that reads skills and can be pasted into a chat that does not.
 */
export function buildCreatedSkillBody(input: {
  doc: ProcessDoc;
  steps: PipelineStep[];
  corrections: Correction[];
  /** Text of the newest good example, when there is one. */
  example?: string;
}): string {
  const { doc, steps, corrections, example } = input;
  const what = getSection(doc, 'what');
  const good = getSection(doc, 'good');
  const constraints = getSection(doc, 'constraints');
  const rules = newestFirstUnique(corrections).slice(0, MAX_SKILL_RULES);
  const parts: string[] = [`# ${doc.fm.title}`];
  if (what) parts.push(what);
  if (steps.length) parts.push(['## Steps', '', ...steps.map((s, i) => `${i + 1}. ${s.title}`)].join('\n'));
  if (good) parts.push(`## What a good result looks like\n\n${good}`);
  const rulesList = [...(constraints ? [constraints] : []), ...rules.map((c, i) => `${i + 1}. ${ruleText(c)}`)];
  if (rulesList.length) parts.push(['## Rules', '', ...rulesList].join('\n\n'));
  if (example && countWords(example) <= MAX_EXAMPLE_WORDS) parts.push(`## Example of a good result\n\n${example.trim()}`);
  parts.push(`## Do not\n\n${NO_INVENTING}`);
  return parts.join('\n\n');
}

/** A usable description when the agent gave none: what the process does, and when to reach for the skill. */
export function defaultSkillDescription(doc: ProcessDoc): string {
  const what = firstSentence(getSection(doc, 'what') || doc.fm.title);
  return `${what.replace(/\.$/, '')}. Use when the user asks for "${doc.fm.title}".`.slice(0, 1024);
}
