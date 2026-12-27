import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AUTOMATION_LABEL,
  DEFAULT_INTERVIEW,
  FILE,
  FREQUENCY_LABEL,
  InterviewInput,
  LoamError,
  loadKb,
  loadState,
  parseInterview,
  planSaveInterview,
  renderInterview,
  skillsIntroForAgent,
} from '@loam/core';
import { z } from 'zod';
import type { Ctx } from '../context';
import { commit, defineTool } from '../tools/define';
import { requireBase } from '../tools/read';

export function registerInterviewTools(server: McpServer, ctx: Ctx): void {
  defineTool(server, ctx, {
    name: 'memigo_get_interview_script',
    title: 'Get the onboarding interview script',
    description:
      'Call this when the user says "Run my Memigo onboarding interview" (or wants to redo it). Returns how to run the interview, the stage to run, and what is already saved. Without a stage it returns the outline; call it again with a stage id to get that stage\'s questions. It is short (about four minutes): ask one question at a time.',
    input: { stage: z.string().optional().describe('Stage id from the outline, e.g. you, tasks, focus, voice, summary') },
    kind: 'read',
    handler: async ({ stage }, ready) => {
      await requireBase(ready);
      let script;
      let raw = '';
      try {
        raw = await ready.store.readFile(FILE.interview);
        script = parseInterview(raw);
      } catch {
        const version = Number((/"version"\s*:\s*(\d+)/.exec(raw) ?? [])[1]);
        if (version > DEFAULT_INTERVIEW.version) {
          throw new LoamError(
            `This folder's interview script (version ${version}) was written by a newer Memigo than this extension, which reads up to version ${DEFAULT_INTERVIEW.version}. Ask the user to update the Memigo extension in their agent (the newest one is on the Memigo download page).`,
          );
        }
        throw new LoamError('The interview script (.memigo/interview.json) is missing or damaged. Ask the user to open the Memigo app and press "Update interview script".');
      }
      const snap = await loadKb(ready.store, ready.today());
      const state = await loadState(ready.store);
      const profile = snap.profile && !snap.profile.empty ? `${snap.profile.fm.name || 'name not set'}, ${snap.profile.fm.role || 'role not set'}` : '';
      return renderInterview(script, stage, state?.interview, {
        profile,
        processes: snap.processes.map((p) => `${p.fm.title} (${FREQUENCY_LABEL[p.fm.frequency].toLowerCase()}, ${p.fm.minutes_per_run} min)`),
      });
    },
  });

  defineTool(server, ctx, {
    name: 'memigo_save_interview',
    title: 'Save the interview results',
    description:
      'Saves what the interview found: creates profile.md, a folder for each process (its pipeline of steps and empty corrections; no skill), the people, goals and metrics the user named (one short line each), the glossary and the clients, projects and systems. Names stay as the person says them, with a Latin alias. Safe to call several times: existing processes are updated and keep their runs, corrections, examples and skills. Call it with complete: true only after the user confirmed the process map. If the user gets tired, call it with what you have and the stage you reached.',
    input: InterviewInput.shape,
    kind: 'write',
    handler: async (args, ready) => {
      await requireBase(ready);
      const { plan, saved } = await planSaveInterview(ready.store, InterviewInput.parse(args), ready.today());
      await commit(ready, plan);
      const p = args.profile;
      const lines = [
        args.complete ? 'Interview saved and marked complete.' : `Interview progress saved${args.stage ? ` (stage: ${args.stage})` : ''}.`,
        `Profile: ${[p.name, p.role && (p.company ? `${p.role} at ${p.company}` : p.role)].filter(Boolean).join(', ') || 'saved'}.`,
      ];
      if (saved.length) {
        lines.push('', 'Processes:');
        for (const s of saved) {
          const shape = s.percent === null ? AUTOMATION_LABEL[s.automation].toLowerCase() : `${s.percent}% automatable`;
          lines.push(`- ${s.slug}: ${s.title} — ${s.hours === null ? 'hours per year unknown' : `~${s.hours} h/year`}, ${s.steps} step${s.steps === 1 ? '' : 's'}, ${shape} (${s.created ? 'new' : 'updated'})`);
        }
      }
      const counts = [
        [args.people?.length ?? 0, 'person', 'people'],
        [args.goals?.length ?? 0, 'goal', 'goals'],
        [args.metrics?.length ?? 0, 'metric', 'metrics'],
      ].filter(([n]) => Number(n) > 0);
      if (counts.length) lines.push('', `Context saved: ${counts.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ')}.`);
      lines.push(...plan.notes.map((n) => `Note: ${n}`));
      if (args.complete) {
        lines.push(
          '',
          skillsIntroForAgent(saved),
          '',
          'Tell them they can press Refresh in the Memigo app (Chrome or Edge) to see their profile map and their processes as pipelines.',
        );
      }
      return lines.join('\n');
    },
  });
}
