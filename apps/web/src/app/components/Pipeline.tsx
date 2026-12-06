import { type PipelineStep, type ProcessInfo, type StepAuto } from '@loam/core';
import { Lightbulb } from 'lucide-react';
import { cn } from '../lib/cn';
import { CopyField } from './CopyField';
import { Badge } from './ui/badge';

export const LEVEL_LABEL: Record<StepAuto, string> = { manual: 'You do it', partial: 'Agent helps', auto: 'Agent does it' };
const LEVEL_TONE = { manual: 'muted', partial: 'neutral', auto: 'success' } as const;

const dot = (auto: StepAuto | undefined) =>
  cn('size-3 rounded-full border', auto === 'auto' ? 'border-accent-ink bg-accent' : auto === 'partial' ? 'border-accent-ink bg-accent-soft' : 'border-line bg-surface');

/** The shape of a process at a glance: one dot per step, filled when an agent can do it. */
export function PipelineDots({ steps }: { steps: PipelineStep[] }) {
  if (steps.length === 0) return <span className="t-secondary">No steps yet</span>;
  const count = (a: StepAuto) => steps.filter((s) => s.auto === a).length;
  const label = `${steps.length} step${steps.length === 1 ? '' : 's'}: ${count('manual')} by you, ${count('partial')} with the agent’s help, ${count('auto')} done by the agent`;
  return (
    <span role="img" aria-label={label} className="inline-flex flex-wrap items-center gap-1">
      {steps.slice(0, 12).map((s, i) => (
        <span key={i} className={dot(s.auto)} />
      ))}
      {steps.length > 12 ? <span className="t-secondary">+{steps.length - 12}</span> : null}
    </span>
  );
}

/** How much of the process an agent can do, as a number and a bar. */
export function PercentBar({ percent, className }: { percent: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span className="h-2 w-20 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
      </span>
      <span className="tabular-nums">{percent}%</span>
    </span>
  );
}

/** The steps of a process, one under the other. Where a skill would help, the agent's reason sits right under the step. */
export function Pipeline({ proc, onSkill }: { proc: ProcessInfo; onSkill: (name: string) => void }) {
  const { steps } = proc;
  if (steps.length === 0) {
    return <p className="t-secondary">No steps yet. Tell your agent how you do this, step by step, and it will draw them here.</p>;
  }
  return (
    <ol className="m-0 list-none p-0">
      {steps.map((s, i) => (
        <li key={`${i}-${s.title}`} className="flex gap-4">
          <div className="flex flex-col items-center">
            <span
              aria-hidden
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full border text-[15px] font-medium tabular-nums',
                s.auto === 'auto' ? 'border-accent-ink bg-accent text-on-accent' : s.auto === 'partial' ? 'border-accent-ink bg-accent-soft text-accent-ink' : 'border-line bg-surface text-muted',
              )}
            >
              {i + 1}
            </span>
            {i < steps.length - 1 ? <span aria-hidden className="my-1 w-px flex-1 bg-line" /> : null}
          </div>
          <div className="min-w-0 flex-1 pb-6">
            <p className="font-medium">
              <span className="sr-only">Step {i + 1}: </span>
              {s.title}
            </p>
            {s.auto || s.skills.length > 0 ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {s.auto ? <Badge tone={LEVEL_TONE[s.auto]}>{LEVEL_LABEL[s.auto]}</Badge> : null}
                {s.skills.map((name) => (
                  <button key={name} type="button" onClick={() => onSkill(name)} className="inline-flex h-[22px] items-center rounded-sm border border-accent-ink px-2 text-[13px] font-medium text-accent-ink hover:bg-accent-soft">
                    Skill: {name}
                  </button>
                ))}
              </div>
            ) : null}
            {s.idea && s.skills.length === 0 ? (
              <div className="mt-3 rounded-md border border-line bg-bg p-3 text-[15px]">
                <p className="mb-1 flex items-center gap-2 font-medium">
                  <Lightbulb size={16} aria-hidden /> A skill would help here
                </p>
                <p>{s.idea}</p>
                <p className="t-secondary mb-1 mt-3">If you want it, tell your agent:</p>
                <CopyField text={`Make a skill for step ${i + 1} of “${proc.fm.title}”`} />
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
