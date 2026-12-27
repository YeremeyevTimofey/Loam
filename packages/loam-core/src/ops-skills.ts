import { makeAuditEntry } from './audit';
import { FILE, MAX_NOTE_BYTES, MAX_SKILL_BYTES } from './constants';
import { normalizeText, parseDoc } from './frontmatter';
import { loadProcess } from './kb';
import { newPlan, readOrNull, stage, type Plan } from './plan';
import { buildProcess, parseProcess, parseSteps, renderSteps, setSection, stepsOf } from './process';
import { describeIssues, ImportedSkillInput, ReviewVerdict, SkillFrontmatter } from './schema';
import { scanSkill, type ScanResult } from './scanner';
import {
  buildSkill,
  expectedAgentFiles,
  listAgentSkillFiles,
  loadSkills,
  parseSkill,
} from './skills';
import { buildCreatedSkillBody, defaultSkillDescription } from './skillgen';
import { isSlug, slugify } from './paths';
import { LoamError, type KbStore } from './types';

export interface ImportResult {
  /** The skill is (or, once the plan is applied, will be) added. */
  accepted: boolean;
  /** The scanner found something high-risk and nothing is added until the person says they understand the risk. */
  needsConfirmation: boolean;
  /** Folder name the skill would get; null when the file could not even be read. */
  name: string | null;
  scan: ScanResult | null;
  /** A problem that is not a security finding: unreadable header, name already taken. */
  error: string | null;
  /** What the preview shows. */
  preview: { description: string; license: string | null; capabilities: string[]; body: string; words: number } | null;
  /** Writing the skill (if accepted) and the audit entry. Always has an audit entry. */
  plan: Plan;
}

const wordsOf = (t: string) => (t.trim() === '' ? 0 : t.trim().split(/\s+/).length);

/**
 * Reads and scans a stranger's skill. Nothing is written until the returned plan is applied.
 * The scan never refuses a skill. What looks risky is shown, and a skill with a high-risk finding is only added once
 * the person has said they understand the risk (`acknowledgeRisks`). A skill that cannot be read at all, is too large or
 * has a name that is taken is a different matter: those come back as an `error`.
 */
export async function planImportSkill(
  store: KbStore,
  input: { content: string; origin: 'file' | 'paste'; today: string; acknowledgeRisks?: boolean },
): Promise<ImportResult> {
  const plan = newPlan();
  const text = normalizeText(input.content);
  const result: ImportResult = { accepted: false, needsConfirmation: false, name: null, scan: null, error: null, preview: null, plan };
  const reject = async (scan: ScanResult | null, detail: string) => {
    plan.audit.push(
      await makeAuditEntry({ action: 'reject', skill: result.name ?? '(unreadable)', source: 'imported', scanner: scan ? 'fail' : null, verdict: null, content: input.content, detail }),
    );
    return result;
  };

  if (new TextEncoder().encode(text).length > MAX_SKILL_BYTES) {
    result.error = `This file is too large to be a skill (over ${Math.round(MAX_SKILL_BYTES / 1000)} KB).`;
    return reject(null, result.error);
  }
  let parsed;
  try {
    parsed = parseDoc(text);
  } catch (error) {
    result.error = error instanceof Error ? error.message : 'The file header could not be read.';
    return reject(null, result.error);
  }
  if (!parsed.hasFrontmatter) {
    result.error = 'This file has no header. A skill starts with a block between two --- lines that gives its name and description.';
    return reject(null, result.error);
  }
  const fields = ImportedSkillInput.safeParse(parsed.data);
  if (!fields.success) {
    result.error = `The skill header is not valid: ${describeIssues(fields.error)}.`;
    return reject(null, result.error);
  }
  const name = slugify(fields.data.name);
  if (!name) {
    result.error = 'The skill name has no usable letters or digits.';
    return reject(null, result.error);
  }
  result.name = name;
  const capabilities = fields.data.capabilities.length ? fields.data.capabilities : ['read'];
  result.preview = {
    description: fields.data.description,
    license: fields.data.license ?? null,
    capabilities,
    body: parsed.body,
    words: wordsOf(parsed.body),
  };

  const profileText = (await readOrNull(store, FILE.profile)) ?? undefined;
  const scan = scanSkill({
    text,
    body: parsed.body,
    description: fields.data.description,
    license: fields.data.license,
    capabilities,
    source: 'imported',
    frontmatterKeys: Object.keys(parsed.data),
    profileText,
  });
  result.scan = scan;
  if (scan.verdict === 'fail' && !input.acknowledgeRisks) {
    result.needsConfirmation = true;
    return result;
  }

  if ((await store.exists(`skills/${name}/SKILL.md`)) || (await store.exists(`processes/${name}/process.md`))) {
    result.error = `A skill or process called "${name}" already exists. Rename the skill in its header and try again.`;
    return reject(scan, 'name already taken');
  }

  const fm: SkillFrontmatter = {
    name,
    description: fields.data.description,
    source: 'imported',
    capabilities: ['read'],
    license: fields.data.license,
    origin: input.origin,
    imported_at: input.today,
    reviewed: false,
    scanner: scan.verdict === 'pass' ? 'pass' : scan.verdict === 'warn' ? 'warn' : 'risk',
  };
  await stage(plan, store, `skills/${name}/SKILL.md`, buildSkill(fm, parsed.body), `Add the skill "${name}"`);
  plan.audit.push(
    await makeAuditEntry({
      action: 'import',
      skill: name,
      source: 'imported',
      scanner: scan.verdict,
      verdict: null,
      content: input.content,
      detail: `origin: ${input.origin}${scan.verdict === 'fail' ? '; high-risk findings accepted by the user' : ''}`,
    }),
  );
  result.accepted = true;
  return result;
}

export async function planDeleteSkill(store: KbStore, name: string): Promise<Plan> {
  const path = `skills/${name}/SKILL.md`;
  const raw = await readOrNull(store, path);
  if (raw === null) throw new LoamError(`There is no skill called "${name}" in your library.`);
  const plan = newPlan();
  await stage(plan, store, path, null, `Delete the skill "${name}"`);
  await unlinkSkill(plan, store, name);
  let source = 'unknown';
  try {
    source = parseSkill(path, raw, 'library').fm.source;
  } catch {
    /* damaged file: still deletable */
  }
  plan.audit.push(await makeAuditEntry({ action: 'delete', skill: name, source, scanner: null, verdict: null, content: raw }));
  return plan;
}

/** Takes a deleted skill's name out of the processes that point to it. */
async function unlinkSkill(plan: Plan, store: KbStore, name: string): Promise<void> {
  const dirs = (await store.listFiles('processes').catch(() => [])).filter((e) => e.kind === 'dir');
  for (const dir of dirs) {
    const path = `${dir.path}/process.md`;
    const raw = await readOrNull(store, path);
    if (raw === null) continue;
    let doc;
    try {
      doc = parseProcess(raw, path);
    } catch {
      continue;
    }
    const steps = stepsOf(doc);
    if (!doc.fm.skills.includes(name) && !steps.some((s) => s.skills.includes(name))) continue;
    const next = steps.map((s) => ({ ...s, skills: s.skills.filter((n) => n !== name) }));
    const withSteps = steps.length ? setSection(doc, 'steps', renderSteps(next)) : doc;
    await stage(plan, store, path, buildProcess({ ...withSteps, fm: { ...doc.fm, skills: doc.fm.skills.filter((n) => n !== name) } }), `Unlink the skill "${name}" from "${doc.fm.title}"`);
  }
}

export interface CreateSkillInput {
  /** Folder and skill name. Defaults to the process name. */
  name?: string;
  /** What the skill does and when to use it. Without it, one is made from the process. */
  description?: string;
  /** The process the skill comes from. Its steps, good result, constraints and corrections feed the skill unless `instructions` is given. */
  process?: string;
  /** 1-based steps of the process the skill covers. All steps when omitted. */
  steps?: number[];
  /** The body of the skill, written by the agent. Without it the body is built from the process. */
  instructions?: string;
  /** Change a skill that was created before. */
  replace?: boolean;
  today: string;
}

/**
 * Creates a skill because the person asked for one. It is stored in the standard Agent Skills layout (`skills/<name>/SKILL.md`),
 * written to be self-contained (no Memigo tools or paths in the text), and linked from the process or the steps it covers.
 */
export async function planCreateSkill(store: KbStore, input: CreateSkillInput): Promise<{ plan: Plan; name: string; path: string }> {
  const plan = newPlan();
  const proc = input.process ? await loadProcessFor(store, input.process, input.today) : null;
  const allSteps = proc ? stepsOf(proc.doc) : [];
  const chosen = input.steps?.length ? [...new Set(input.steps)].sort((a, b) => a - b) : [];
  for (const n of chosen) {
    if (n < 1 || n > allSteps.length) throw new LoamError(`"${proc?.fm.title}" has ${allSteps.length} step${allSteps.length === 1 ? '' : 's'}, so there is no step ${n}.`);
  }
  const wholeProcess = chosen.length === 0 || chosen.length === allSteps.length;
  const covered = wholeProcess ? allSteps : chosen.map((n) => allSteps[n - 1]!);

  const base = input.name?.trim() || (proc ? (wholeProcess ? proc.slug : `${proc.slug}-step-${chosen.join('-')}`) : '');
  const name = slugify(base);
  if (!name || !isSlug(name)) throw new LoamError('Give the skill a name made of lowercase letters, digits and hyphens, for example weekly-client-report.');
  const path = `skills/${name}/SKILL.md`;
  const existing = await readOrNull(store, path);
  if (existing !== null) {
    let source = 'unknown';
    try {
      source = parseSkill(path, existing, 'library').fm.source;
    } catch {
      /* damaged file */
    }
    if (source === 'imported') throw new LoamError(`"${name}" is a skill the user imported. Choose another name.`);
    if (!input.replace) throw new LoamError(`There is already a skill "${name}". To change it, ask the user and call again with replace: true. Otherwise choose another name.`);
  }

  let body = input.instructions?.trim() ?? '';
  if (body === '') {
    if (!proc) throw new LoamError('A skill that does not come from a process needs its instructions: pass them in `instructions`.');
    const newestGood = proc.examples.find((e) => e.kind === 'good');
    const example = newestGood ? await readOrNull(store, newestGood.path) : null;
    body = buildCreatedSkillBody({ doc: proc.doc, steps: covered, corrections: proc.corrections, example: example ?? undefined });
  }
  if (new TextEncoder().encode(body).length > MAX_NOTE_BYTES) throw new LoamError('The skill text is too long. Keep it under about 200 KB.');
  const description = (input.description?.trim() || (proc ? defaultSkillDescription(proc.doc) : '')).replace(/\s+/g, ' ');
  if (description === '') throw new LoamError('A skill needs a description: what it does and when to use it.');
  if (description.length > 1024) throw new LoamError('The description is longer than 1024 characters. Shorten it: one or two sentences on what the skill does and when to use it.');

  const fm: SkillFrontmatter = {
    name,
    description,
    source: 'created',
    capabilities: ['read'],
    reviewed: false,
    ...(proc ? { process: proc.slug } : {}),
    ...(proc && !wholeProcess ? { steps: chosen } : {}),
    updated: input.today,
  };
  await stage(plan, store, path, buildSkill(fm, body), `${existing === null ? 'Create' : 'Update'} the skill "${name}"`);

  if (proc) {
    let doc = proc.doc;
    if (wholeProcess) {
      if (!doc.fm.skills.includes(name)) doc = { ...doc, fm: { ...doc.fm, skills: [...doc.fm.skills, name] } };
    } else {
      const next = allSteps.map((s, i) => (chosen.includes(i + 1) && !s.skills.includes(name) ? { ...s, skills: [...s.skills, name] } : s));
      doc = setSection(doc, 'steps', renderSteps(next));
    }
    if (doc !== proc.doc) await stage(plan, store, proc.path, buildProcess({ ...doc, fm: { ...doc.fm, updated: input.today } }), `Link the skill "${name}" to "${proc.fm.title}"`);
  }
  const where = proc ? (wholeProcess ? `the whole process "${proc.fm.title}"` : `step${chosen.length === 1 ? '' : 's'} ${chosen.join(', ')} of "${proc.fm.title}"`) : 'scratch';
  plan.notes.push(`${existing === null ? 'Created' : 'Updated'} the skill "${name}" from ${where}. It is stored as skills/${name}/SKILL.md and copied where file-reading agents look. The person can download it on the Skills screen to use it in another agent.`);
  return { plan, name, path };
}

async function loadProcessFor(store: KbStore, slug: string, today: string) {
  if (!isSlug(slug) || !(await store.exists(`processes/${slug}/process.md`))) {
    const known = (await store.listFiles('processes').catch(() => [])).filter((e) => e.kind === 'dir').map((e) => e.name);
    throw new LoamError(`There is no process "${slug}". ${known.length ? `Known processes: ${known.join(', ')}.` : 'There are no processes yet.'}`);
  }
  return loadProcess(store, slug, today);
}

/**
 * Records what the user's agent concluded about an imported skill.
 *
 * IMPORTANT: the verdict is information for the user. It must never be used as an access check
 * and it never changes `capabilities`. Even "safe" grants nothing; the rules in AGENTS.md and the
 * scanner decide what a skill may do. Do not build logic on `review_verdict` or `reviewed`.
 */
export async function planSetSkillReview(
  store: KbStore,
  input: { name: string; verdict: string; note: string; today: string },
): Promise<Plan> {
  const verdict = ReviewVerdict.safeParse(input.verdict);
  if (!verdict.success) throw new LoamError('The verdict must be one of: safe, suspicious, unsafe.');
  const path = `skills/${input.name}/SKILL.md`;
  const raw = await readOrNull(store, path);
  if (raw === null) throw new LoamError(`There is no imported skill called "${input.name}".`);
  const skill = parseSkill(path, raw, 'library');
  if (skill.fm.source !== 'imported') throw new LoamError(`"${input.name}" is not an imported skill, so it has no review.`);
  const note = input.note.replace(/\s+/g, ' ').trim().slice(0, 300);
  const fm: SkillFrontmatter = { ...skill.fm, reviewed: true, review_verdict: verdict.data, review_note: note };
  const plan = newPlan();
  await stage(plan, store, path, buildSkill(fm, skill.body), `Record the review of "${input.name}"`);
  plan.audit.push(await makeAuditEntry({ action: 'review', skill: input.name, source: 'imported', scanner: skill.fm.scanner === 'risk' ? 'fail' : (skill.fm.scanner ?? null), verdict: verdict.data, content: raw, detail: note }));
  return plan;
}

/**
 * Rebuilds the Memigo-owned part of the agent skill folders (.claude/skills and .agents/skills) from skills/ and
 * processes/. Folders without the memigo- prefix are never touched.
 */
export async function planSyncAgentSkills(store: KbStore): Promise<Plan> {
  const plan = newPlan();
  const { skills } = await loadSkills(store);
  const expected = expectedAgentFiles(skills);
  for (const [path, text] of expected) await stage(plan, store, path, text);
  for (const path of await listAgentSkillFiles(store)) {
    if (!expected.has(path)) await stage(plan, store, path, null, 'Remove a copy of a skill that no longer exists');
  }
  const n = plan.changes.length;
  plan.notes.push(n === 0 ? 'Agent skills are already up to date.' : `${n} file${n === 1 ? '' : 's'} updated in .claude/skills and .agents/skills.`);
  if (n > 0) {
    plan.audit.push(await makeAuditEntry({ action: 'sync', skill: '*', source: 'sync', scanner: null, verdict: null, content: [...expected.values()].join('\n'), detail: `${n} file${n === 1 ? '' : 's'} updated` }));
  }
  return plan;
}
