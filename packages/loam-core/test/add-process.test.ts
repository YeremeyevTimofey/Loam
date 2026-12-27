import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  automationPercent,
  loadKb,
  loadSkills,
  loadState,
  parseCorrections,
  parseSteps,
  planAddProcess,
  planCreateSkill,
  planLogRun,
  planRecordCorrection,
  planSaveInterview,
  processSlug,
  renderSteps,
  skillSuggestions,
  stepsOf,
  type AddProcessInput,
} from '../src';
import { freshBase, TODAY } from './helpers';

const invoice = {
  title: 'Monthly invoice check',
  frequency: 'monthly',
  minutes_per_run: 120,
  automation: 'needs-access',
  what: 'Check the invoices against the hours.',
  steps: ['Export the hours', 'Compare them with the invoices'],
  good: 'Nothing is left unexplained.',
} as AddProcessInput;

describe('adding one process while working together', () => {
  it('builds the process and an empty corrections file, no skill, and says how many hours a year it is', async () => {
    const store = await freshBase();
    const { plan, saved } = await planAddProcess(store, invoice, TODAY);
    await applyPlan(store, plan);
    expect(saved).toMatchObject({ slug: 'monthly-invoice-check', title: 'Monthly invoice check', created: true, hours: 24, automation: 'needs-access', steps: 2, percent: null });
    for (const file of ['process.md', 'corrections.md']) expect(await store.exists(`processes/monthly-invoice-check/${file}`), file).toBe(true);
    // skills come when the person asks for one
    expect(await store.exists('processes/monthly-invoice-check/SKILL.md')).toBe(false);
    expect((await loadSkills(store)).skills).toEqual([]);
    const process = await store.readFile('processes/monthly-invoice-check/process.md');
    expect(process).toMatch(/minutes_per_run: 120/);
    expect(process).toMatch(/1\. Export the hours/);
    const snap = await loadKb(store, TODAY);
    const p = snap.processes.find((x) => x.slug === 'monthly-invoice-check')!;
    expect(p.hasSkill).toBe(false);
    expect(p.steps.map((s) => s.title)).toEqual(['Export the hours', 'Compare them with the invoices']);
  });

  it('leaves the interview exactly as it was: a finished interview stays finished', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planSaveInterview(store, { profile: { name: 'Sarah' }, processes: [], complete: true, stage: 'summary' } as never, TODAY)).plan);
    const before = await loadState(store);
    expect(before?.interview).toMatchObject({ status: 'complete', stage: 'summary' });
    await applyPlan(store, (await planAddProcess(store, invoice, TODAY)).plan);
    expect((await loadState(store))?.interview).toEqual(before?.interview);
  });

  it('a step saved as a guess keeps its mark, and confirming it keeps what the step already had', async () => {
    const store = await freshBase();
    const save = async (steps: AddProcessInput['steps']) => applyPlan(store, (await planAddProcess(store, { ...invoice, steps }, TODAY)).plan);
    const steps = async () => (await loadKb(store, TODAY)).processes[0]!.steps;
    await save([{ title: 'Sort the invoices (guess)', auto: 'partial', idea: 'Same columns every month.' }]);
    expect((await steps())[0]).toMatchObject({ title: 'Sort the invoices (guess)', auto: 'partial' });
    // the person confirms it: saved again without the mark, nothing else said about it
    await save(['Sort the invoices']);
    expect((await steps())[0]).toMatchObject({ title: 'Sort the invoices', auto: 'partial', idea: 'Same columns every month.' });
  });

  it('updates a process with the same name, whatever the capital letters, and says it did not create one', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, invoice, TODAY)).plan);
    const again = await planAddProcess(store, { ...invoice, title: 'monthly INVOICE check', minutes_per_run: 90 }, TODAY);
    expect(again.saved).toMatchObject({ slug: 'monthly-invoice-check', created: false, hours: 18 });
    // a different title is a different process
    const other = await planAddProcess(store, { ...invoice, title: 'Quarterly invoice check', minutes_per_run: 60 }, TODAY);
    expect(other.saved).toMatchObject({ slug: 'quarterly-invoice-check', created: true });
  });

  it('changes the numbers and keeps the runs, the corrections and the examples', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, invoice, TODAY)).plan);
    await applyPlan(store, await planLogRun(store, 'monthly-invoice-check', TODAY));
    await applyPlan(store, await planRecordCorrection(store, { slug: 'monthly-invoice-check', note: 'Put the totals first', before: 'a', after: 'b', today: TODAY }));
    await store.writeFile('processes/monthly-invoice-check/examples/good-01.md', '# A good one\n');
    const again = await planAddProcess(store, { ...invoice, minutes_per_run: 90 }, TODAY);
    expect(again.saved).toMatchObject({ created: false, hours: 18 });
    await applyPlan(store, again.plan);
    const process = await store.readFile('processes/monthly-invoice-check/process.md');
    expect(process).toMatch(/minutes_per_run: 90/);
    expect(process).toMatch(/runs: 1/);
    expect(process).toMatch(/corrections: 1/);
    expect(parseCorrections(await store.readFile('processes/monthly-invoice-check/corrections.md'))).toHaveLength(1);
    expect(await store.readFile('processes/monthly-invoice-check/examples/good-01.md')).toBe('# A good one\n');
  });

  it('keeps what the update does not mention: a call with only the title and the numbers leaves the steps and the text as they were', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, invoice, TODAY)).plan);
    const bare = { title: 'Monthly invoice check', frequency: 'monthly', minutes_per_run: 100, automation: 'needs-access' } as AddProcessInput;
    await applyPlan(store, (await planAddProcess(store, bare, TODAY)).plan);
    const p = (await loadKb(store, TODAY)).processes[0]!;
    expect(p.steps.map((s) => s.title)).toEqual(['Export the hours', 'Compare them with the invoices']);
    expect(await store.readFile('processes/monthly-invoice-check/process.md')).toContain('Check the invoices against the hours.');
  });

  it('knows a task with no fixed rhythm only by the person\'s own estimate of how often', async () => {
    const store = await freshBase();
    const without = await planAddProcess(store, { ...invoice, title: 'Handle a complaint', frequency: 'ad-hoc', minutes_per_run: 45 }, TODAY);
    expect(without.saved.hours).toBeNull();
    expect(without.plan.notes.join(' ')).toMatch(/ad-hoc without runs_per_year/);
    const withRuns = await planAddProcess(store, { ...invoice, title: 'Handle a complaint', frequency: 'ad-hoc', minutes_per_run: 45, runs_per_year: 8 }, TODAY);
    expect(withRuns.saved.hours).toBe(6);
  });

  it('takes the folder name from the title when the one asked for is not valid', () => {
    expect(processSlug({ title: 'Monthly invoice check', slug: 'My Folder!' })).toBe('monthly-invoice-check');
    expect(processSlug({ title: 'Monthly invoice check', slug: 'invoices' })).toBe('invoices');
    expect(processSlug({ title: '!!!' })).toBe('process');
  });
});

describe('a process is a pipeline', () => {
  const pipeline = {
    ...invoice,
    steps: [
      'Export the hours',
      { title: 'Compare them with the invoices', auto: 'auto', idea: 'Same checks every month; saves about 40 minutes' },
      { title: 'Ask finance about the gaps', auto: 'manual' },
    ],
    automation_percent: 92,
  } as AddProcessInput;

  it('writes one numbered line per step, with the level and the idea only where there is something to say', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, pipeline, TODAY)).plan);
    const text = await store.readFile('processes/monthly-invoice-check/process.md');
    expect(text).toContain('automation_percent: 92');
    expect(text).toContain('1. Export the hours\n2. Compare them with the invoices [auto] [idea: Same checks every month; saves about 40 minutes]\n3. Ask finance about the gaps [manual]');
    const p = (await loadKb(store, TODAY)).processes[0]!;
    expect(p.percent).toBe(92);
    expect(p.steps.map((s) => s.auto)).toEqual([undefined, 'auto', 'manual']);
  });

  it('reads tags at the end of a line only, so a title with brackets or numbers stays whole', () => {
    expect(parseSteps('1. Check [Looker] numbers [partial]\n2. Reply to the client (draft) [skill: reply-drafter, tone-check]\n- Plain line')).toEqual([
      { title: 'Check [Looker] numbers', auto: 'partial', skills: [] },
      { title: 'Reply to the client (draft)', skills: ['reply-drafter', 'tone-check'] },
      { title: 'Plain line', skills: [] },
    ]);
    const steps = parseSteps('1. One [auto] [skill: a]\n2. Two [idea: Helps a lot]');
    expect(parseSteps(renderSteps(steps))).toEqual(steps);
  });

  it('works out the share of the process an agent can do from its steps when nobody gave a number', () => {
    const doc = (steps: string) => ({ fm: { skills: [] } as never, sections: [{ heading: 'Steps', body: steps }] });
    expect(automationPercent(doc('1. A [auto]\n2. B [partial]\n3. C [manual]\n4. D [auto]'))).toBe(63);
    expect(automationPercent(doc('1. A [auto]\n2. B'))).toBeNull(); // one step without a level: unknown
    expect(automationPercent({ fm: { automation_percent: 91.6, skills: [] } as never, sections: [] })).toBe(92);
  });

  it('keeps the skill links and ideas of a step when the agent sends the same step again', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, pipeline, TODAY)).plan);
    await applyPlan(store, (await planCreateSkill(store, { process: 'monthly-invoice-check', steps: [2], today: TODAY })).plan);
    const again = { ...pipeline, steps: ['Export the hours', 'compare them with the invoices', 'Ask finance about the gaps', 'Send the result'] } as AddProcessInput;
    await applyPlan(store, (await planAddProcess(store, again, TODAY)).plan);
    const steps = stepsOf((await loadKb(store, TODAY)).processes[0]!.doc);
    expect(steps.map((s) => s.title)).toEqual(['Export the hours', 'compare them with the invoices', 'Ask finance about the gaps', 'Send the result']);
    expect(steps[1]).toMatchObject({ auto: 'auto', skills: ['monthly-invoice-check-step-2'] });
  });

  it('suggests a skill for the whole process only when 90% of it can be automated and no skill covers it, and for a step that has an idea', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, pipeline, TODAY)).plan);
    const p = (await loadKb(store, TODAY)).processes[0]!;
    expect(p.suggestions.map((s) => [s.scope, s.step])).toEqual([['process', undefined], ['step', 2]]);
    expect(skillSuggestions({ ...p.doc, fm: { ...p.doc.fm, automation_percent: 89 } }).map((s) => s.scope)).toEqual(['step']);
    // once a skill covers the whole process, the process is no longer suggested; the step with an idea still is
    await applyPlan(store, (await planCreateSkill(store, { process: 'monthly-invoice-check', today: TODAY })).plan);
    expect((await loadKb(store, TODAY)).processes[0]!.suggestions.map((s) => [s.scope, s.step])).toEqual([['step', 2]]);
  });

  it('a skill for a few steps does not stand in for one for the whole process', async () => {
    const store = await freshBase();
    await applyPlan(store, (await planAddProcess(store, pipeline, TODAY)).plan);
    await applyPlan(store, (await planCreateSkill(store, { process: 'monthly-invoice-check', steps: [1], name: 'hour-exporter', today: TODAY })).plan);
    const p = (await loadKb(store, TODAY)).processes[0]!;
    expect(p.linkedSkills).toEqual(['hour-exporter']);
    expect(p.suggestions.map((s) => [s.scope, s.step])).toEqual([['process', undefined], ['step', 2]]);
  });
});
