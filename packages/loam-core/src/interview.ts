import { InterviewScript, type KbState } from './schema';

/**
 * The reference interview script (§8). It is written to .memigo/interview.json when a base is
 * created, and again when the user presses "Update interview script". The MCP server only reads
 * the copy in the base, so the script can change without reinstalling the extension.
 */
export const DEFAULT_INTERVIEW: InterviewScript = InterviewScript.parse({
  version: 7,
  title: 'Memigo onboarding interview',
  minutes: '3–5',
  rules: [
    'Before the first question tell the person, once: "Talking is faster than typing: use voice input if you can, and answer as fully as you like, in any order."',
    'Four open questions and a confirmation, one at a time. Never ask for a structured answer. After each answer, say in one line what you noted.',
    'Guess what is missing ("weekly, about 40 minutes: right?") rather than ask again. Mark guesses; a step they did not describe is saved ending " (guess)".',
    'Do not sell AI. If a process automates badly, say so and why.',
    'If the person is tired, save progress and offer to continue later.',
    'Any language is fine. Save names as the person says them, with a Latin alias; folder and field names stay in English.',
  ],
  branches: [],
  stages: [
    {
      id: 'you',
      title: 'Who you are',
      goal: 'Role, tools, people and aims.',
      questions: ['Tell me about your work: who you are, where you work, the apps and services you use daily, who you work with most, the projects that come up, and what you aim for or are measured on.'],
      instructions: ['Note people (relation, what to keep in mind), clients and projects, goals and metrics: a sentence or two each.'],
    },
    {
      id: 'tasks',
      title: 'What repeats',
      goal: 'Recurring tasks: how often, how long.',
      questions: ['Which tasks repeat every week or month? For each: roughly how often, how long it takes, and what it involves.'],
      instructions: [
        'Keep what repeats at least twice, in any rhythm; skip one-offs. Ask once, in one message, for missing frequency or minutes.',
        'Then say about how many hours a year they add up to: minutes × runs per year ÷ 60 (daily 250, weekly 50, monthly 12; ad-hoc: ask for runs_per_year).',
      ],
    },
    {
      id: 'focus',
      title: 'The one that costs most',
      goal: 'Steps, a good result, what must never happen.',
      questions: [
        'Which of these costs you the most time or irritates you most? Walk me through it: the steps in order, what a good result looks like, what must never happen. If you can, share an example of a good result or the documents you work from.',
      ],
      instructions: [
        'If they do not choose, take the one with the most hours a year. Note inputs, outputs and where mistakes creep in.',
        'After the final save, save a good example with memigo_add_example. Documents they only work from: note their names in the process inputs.',
      ],
    },
    {
      id: 'voice',
      title: 'Voice and names',
      goal: 'Tone, and names an outsider would not know.',
      questions: ['How should your texts sound (tone, language, sign-off)? And which clients, projects, systems and abbreviations should your assistant know?'],
    },
    {
      id: 'summary',
      title: 'Confirm and save',
      goal: 'Draft the map, let the user correct it, save it.',
      instructions: [
        'Draft the map yourself: per process the fields memigo_save_interview asks for, steps in order, manual / partial / auto per step, and automation_percent. Mark guesses. Say what automating each takes.',
        'Show the map, biggest ready process first, with people, projects, goals and metrics; let the user correct all of it in one reply.',
        'Call memigo_save_interview with everything and complete: true, then save any example. No skill is made now.',
        'Tell them what you remembered, that it is a folder on their computer, and that they can say "change X" or ask "what do you remember about me?". Then explain skills as the save result says.',
        'Offer a first win: the top process now, on this week\'s real input (never invent it). Ask what to fix and remember each fix (memigo_record_correction).',
      ],
    },
  ],
});

export const defaultInterviewJson = (): string => `${JSON.stringify(DEFAULT_INTERVIEW, null, 2)}\n`;

export function parseInterview(text: string): InterviewScript {
  return InterviewScript.parse(JSON.parse(text));
}

/** Text the agent receives from memigo_get_interview_script. */
export function renderInterview(
  script: InterviewScript,
  stageId: string | undefined,
  progress: KbState['interview'] | undefined,
  saved: { profile: string; processes: string[] },
): string {
  const lines: string[] = [`# ${script.title} (${script.minutes} minutes)`, '', '## How to run it', ...script.rules.map((r) => `- ${r}`)];
  const stage = stageId ? script.stages.find((s) => s.id === stageId) : undefined;
  if (stageId && !stage) {
    lines.push('', `Unknown stage "${stageId}". Stages: ${script.stages.map((s) => s.id).join(', ')}.`);
    return lines.join('\n');
  }
  lines.push('', '## Progress');
  if (progress && progress.status !== 'not_started') {
    lines.push(`Status: ${progress.status}. Last stage saved: ${progress.stage ?? 'none'}.`);
  } else lines.push('Not started.');
  if (saved.profile) lines.push(`Saved profile: ${saved.profile}`);
  if (saved.processes.length) lines.push(`Saved processes: ${saved.processes.join('; ')}`);

  if (!stage) {
    lines.push('', '## Stages (in order)');
    script.stages.forEach((s, i) => lines.push(`${i + 1}. ${s.id} — ${s.title}: ${s.goal}`));
    const next = progress?.stage ? script.stages[script.stages.findIndex((s) => s.id === progress.stage) + 1] : script.stages[0];
    lines.push('', `Start with stage "${(next ?? script.stages[0])?.id}": call memigo_get_interview_script with that stage to get its questions.`);
    return lines.join('\n');
  }

  lines.push('', `## Stage: ${stage.title} (${stage.id})`, stage.goal);
  if (stage.questions.length) lines.push('', 'Questions (ask one at a time, adapt to the answers):', ...stage.questions.map((q, i) => `${i + 1}. ${q}`));
  if (stage.uses_branch) {
    lines.push('', 'Also ask the questions of the branch that matches the role from stage "role":');
    for (const b of script.branches) {
      lines.push('', `Branch ${b.id} — ${b.label}. Use when: ${b.recognise}`, ...b.questions.map((q, i) => `${i + 1}. ${q}`));
    }
  }
  if (stage.instructions.length) lines.push('', 'Do this:', ...stage.instructions.map((s, i) => `${i + 1}. ${s}`));
  const index = script.stages.findIndex((s) => s.id === stage.id);
  const next = script.stages[index + 1];
  lines.push('', next ? `When done, move to stage "${next.id}".` : 'This is the last stage.');
  return lines.join('\n');
}

