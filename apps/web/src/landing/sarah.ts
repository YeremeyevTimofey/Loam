import { badge, button, esc, num } from './html.ts';

/** The shape of apps/web/src/demo-data/summary.json (written by `npm run demo:build` from the sample base). */
export interface SarahSummary {
  persona: { name: string; role: string; company: string; industry: string; tools: string[] };
  numbers: { processCount: number; totalHours: number; skillIdeas: number };
  map: { people: number; places: number; goals: number; terms: number };
  processes: {
    slug: string;
    title: string;
    frequency: string;
    minutes: number;
    hours: number | null;
    percent: number | null;
    steps: (string | null)[];
    runs: number;
    corrections: number;
    stable: boolean;
    examples: number;
    skills: string[];
    skillIdea: boolean;
  }[];
  learning: { slug: string; title: string; runs: number; stable: boolean; corrections: { date: string; run: number | null; note: string; was: string | null; should: string | null }[] };
  skills: { name: string; source: string; description: string; scanner: string | null; reviewed: boolean; verdict: string | null; from: string | null; steps: number[] | null }[];
  safety: { reviews: number };
}

const FREQUENCY: Record<string, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', 'ad-hoc': 'Ad hoc' };
const date = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/** One dot per step, filled when an agent can do it: the same picture as in the app. */
const dots = (steps: (string | null)[]): string => {
  const cls = (a: string | null) => (a === 'auto' ? 'border-accent-ink bg-accent' : a === 'partial' ? 'border-accent-ink bg-accent-soft' : 'border-line bg-surface');
  const count = (a: string) => steps.filter((s) => s === a).length;
  const label = `${steps.length} steps: ${count('manual')} by her, ${count('partial')} with the agent’s help, ${count('auto')} done by the agent`;
  return `<span role="img" aria-label="${esc(label)}" class="inline-flex flex-wrap items-center gap-1">${steps.map((a) => `<span class="size-3 rounded-full border ${cls(a)}"></span>`).join('')}</span>`;
};

const bar = (percent: number): string =>
  `<span class="inline-flex items-center gap-2"><span class="h-2 w-16 overflow-hidden rounded-full bg-line" aria-hidden="true"><span class="block h-full rounded-full bg-accent" style="width:${percent}%"></span></span><span class="tabular-nums">${percent}%</span></span>`;

/** Block "Meet Sarah": the fictional example, told through the numbers and files of the sample knowledge base. */
export function renderSarah(s: SarahSummary, links: { demo: string; processBase: string; skills: string }): string {
  const first = s.persona.name.split(' ')[0] ?? s.persona.name;
  const idea = s.processes.find((p) => p.skillIdea);
  const manual = s.processes.filter((p) => p.percent !== null && p.percent < 30);

  const rows = s.processes
    .map(
      (p) => `<tr class="border-b border-line align-top">
        <th scope="row" class="py-3 pr-4 text-left font-medium"><a href="${esc(`${links.processBase}${p.slug}`)}" class="font-medium">${esc(p.title)}</a></th>
        <td class="py-3 pr-4 text-right tabular-nums">${p.hours === null ? '–' : esc(String(p.hours))}</td>
        <td class="py-3 pr-4">${esc(FREQUENCY[p.frequency] ?? p.frequency)}, ${p.minutes} min</td>
        <td class="py-3 pr-4">${dots(p.steps)}</td>
        <td class="py-3">${p.percent === null ? '–' : bar(p.percent)}${p.stable ? ` ${badge('success', 'Stable')}` : ''}</td>
      </tr>`,
    )
    .join('');

  const steps = s.learning.corrections
    .map(
      (c, i) => `<li class="relative border-l border-line pb-6 pl-5 last:pb-0">
        <span class="absolute -left-[5px] top-2 size-[9px] rounded-full bg-accent ring-1 ring-accent-ink/50" aria-hidden="true"></span>
        <p class="t-secondary">${esc(date(c.date))}${c.run !== null ? ` · after run ${c.run}` : ''} · correction ${i + 1}</p>
        <p class="mt-1 font-medium">${esc(c.note)}</p>
        ${c.was && c.should ? `<p class="t-secondary mt-1"><span class="font-medium">Was:</span> ${esc(clip(c.was, 110))}<br><span class="font-medium">Should be:</span> ${esc(clip(c.should, 110))}</p>` : ''}
      </li>`,
    )
    .join('');

  const skillCards = s.skills
    .map((k) => {
      const where = k.from ? `From “${k.from}”${k.steps ? `, step${k.steps.length === 1 ? '' : 's'} ${k.steps.join(', ')}` : ''}` : 'Imported';
      const tags =
        k.source === 'imported'
          ? `${badge('warning', 'Imported')}${k.scanner === 'warn' ? badge('warning', 'Scan notices') : badge('success', 'Scan passed')}${k.reviewed ? badge(k.verdict === 'safe' ? 'success' : 'warning', `Reviewed: ${k.verdict ?? 'yes'}`) : badge('warning', 'Not reviewed')}`
          : `${badge('neutral', where)}`;
      return `<li class="rounded-lg border border-line bg-surface p-4">
        <p class="font-medium">${esc(k.name)}</p>
        <p class="t-secondary mt-1">${esc(clip(k.description, 130))}</p>
        <p class="mt-3 flex flex-wrap gap-1">${tags}</p>
      </li>`;
    })
    .join('');

  const imported = s.skills.find((k) => k.source === 'imported');

  return `<section class="gutter pb-14 md:pb-24" aria-labelledby="sarah-h" id="example">
  <div class="wide">
    <h2 id="sarah-h" class="t-h2 mb-2">Meet ${esc(first)}, an ${esc(s.persona.role.toLowerCase())}</h2>
    <p class="t-secondary mb-5">A fictional example, built from the sample knowledge base you can open yourself.</p>
    <p class="mb-3 max-w-[720px]">${esc(first)} looks after six client accounts at ${esc(s.persona.company)}, a 20-person marketing agency. She answered Memigo's short interview once. Everything below comes from the files that interview and her work with her agent created, and every number is real: open her profile to check.</p>
    <p class="t-secondary mb-10 max-w-[720px]">Her tools: ${esc(s.persona.tools.join(', '))}.</p>

    <h3 class="t-h3 mb-3">1. Her profile is a map, and her regular work is a set of pipelines</h3>
    <p class="mb-5 max-w-[720px]">Around ${esc(first)} sit ${s.map.people} people, ${s.map.places} clients, projects and systems, ${s.map.goals} goals and metrics, and ${s.map.terms} terms an outsider would not know. Her regular work became ${s.numbers.processCount} processes, about ${num(s.numbers.totalHours)} hours a year in all. Each one is a pipeline: every dot is a step, filled when an agent can do it.</p>
    <div class="mb-3 overflow-x-auto rounded-lg border border-line bg-surface">
      <table class="w-full min-w-[34rem] border-collapse px-4 text-left text-[15px]">
        <thead><tr class="border-b border-line text-muted">
          <th scope="col" class="px-0 py-3 pl-4 font-medium">Process</th><th scope="col" class="py-3 pr-4 text-right font-medium">Hours a year</th><th scope="col" class="py-3 pr-4 font-medium">How often</th><th scope="col" class="py-3 pr-4 font-medium">Steps</th><th scope="col" class="py-3 pr-4 font-medium">An agent can do</th>
        </tr></thead>
        <tbody class="[&_th]:pl-4 [&_td:last-child]:pr-4">${rows}</tbody>
      </table>
    </div>
    <p class="t-secondary mb-10 max-w-[720px]">Memigo is straight about how much can be automated. ${idea ? `“${esc(idea.title)}” is about ${idea.percent}% automatable, so her agent suggested a skill for it, once. ` : ''}${manual.length ? `${manual.map((p) => `“${esc(p.title)}”`).join(' and ')} is a live negotiation and stays with her.` : ''} Her agent saves and updates these as the two of them work; ${esc(first)} never fills in a form.</p>

    <h3 class="t-h3 mb-3">2. Her weekly report got better with every correction</h3>
    <p class="mb-5 max-w-[720px]">${esc(first)} asked her agent for the ${esc(s.learning.title.toLowerCase())} ${s.learning.runs} times. After each run she told it what to change, and each correction became a rule the agent reads first next time:</p>
    <ol class="mb-5 max-w-[720px]">${steps}</ol>
    <p class="mb-10 max-w-[720px]">Since then, ${s.learning.runs - (s.learning.corrections.at(-1)?.run ?? 0)} runs in a row needed no change, so Memigo marks the process <strong>stable</strong>. She never edited a file by hand.</p>

    <h3 class="t-h3 mb-3">3. Skills are made when she asks, and they travel</h3>
    <p class="mb-5 max-w-[720px]">A skill is a saved how-to for one kind of work. Memigo does not make one for every process: ${esc(first)} asked her agent for two out of her weekly report, one for the whole process and one for its first two steps. They are plain folders, so she can download either and use it in another agent. One more came from outside.</p>
    <ul class="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">${skillCards}</ul>
    <p class="mb-10 max-w-[720px]">${imported ? `“${esc(imported.name)}” came from outside, so Memigo scanned it, noted that it is long and has no licence, and stored it read-only, like every imported skill. Her own agent then reviewed it and called it safe: a note for her, which never changes what the skill may do. ` : ''}When a skill looks risky, such as one that tells the agent to delete files, the scan says so in plain words and ${esc(first)} decides. Whatever it says, an imported skill can never write to her folder or use the network.</p>

    <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      ${button(links.demo, `Open ${first}'s profile`, 'primary', 'plausible-event-name=Sarah+Demo')}
      ${button(`${links.processBase}${s.learning.slug}`, `See the ${s.learning.title.toLowerCase()} as steps`, 'secondary')}
      ${button(links.skills, 'See her skills', 'secondary')}
    </div>
  </div>
</section>`;
}
