import { planUpdateSection, renderSteps, STEP_AUTOS, type PipelineStep, type ProcessInfo } from '@loam/core';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { LEVEL_LABEL } from './Pipeline';

type Row = PipelineStep & { key: number };
const select = 'h-11 rounded-md border border-line bg-surface px-3 text-base text-ink focus-visible:border-accent-ink';

/** Edit the steps of a process: rename, reorder, say how much of each an agent can do. Skill links and ideas travel with their step. */
export function StepsEditorDialog({ proc, open, onOpenChange }: { proc: ProcessInfo; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { store, today, propose } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [next, setNext] = useState(1);

  useEffect(() => {
    if (!open) return;
    setRows(proc.steps.map((s, i) => ({ ...s, key: i })));
    setNext(proc.steps.length);
    // Only when it opens: a refresh of the page must not wipe what you are typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const patch = (key: number, change: Partial<PipelineStep>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const move = (i: number, by: -1 | 1) =>
    setRows((rs) => {
      const j = i + by;
      if (j < 0 || j >= rs.length) return rs;
      const copy = [...rs];
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      return copy;
    });

  const save = async () => {
    const steps = rows.filter((r) => r.title.trim() !== '').map(({ key: _key, ...step }) => ({ ...step, title: step.title.trim() }));
    const plan = await planUpdateSection(store, { slug: proc.slug, key: 'steps', text: renderSteps(steps), today });
    onOpenChange(false);
    await propose(plan, { title: `Edit the steps of “${proc.fm.title}”` });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Edit the steps</DialogTitle>
          <DialogDescription>One row per step, in order. “Agent helps” and “Agent does it” are what your agent will take on.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {rows.length === 0 ? <p className="t-secondary">No steps yet. Add the first one.</p> : null}
          <ol className="m-0 list-none space-y-3 p-0">
            {rows.map((r, i) => (
              <li key={r.key} className="rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="t-secondary w-6 tabular-nums" aria-hidden>
                    {i + 1}.
                  </span>
                  <Input value={r.title} onChange={(e) => patch(r.key, { title: e.target.value })} aria-label={`Step ${i + 1}`} className="min-w-0 flex-1 basis-60" />
                  <select
                    aria-label={`Who does step ${i + 1}`}
                    className={select}
                    value={r.auto ?? ''}
                    onChange={(e) => patch(r.key, { auto: (e.target.value || undefined) as PipelineStep['auto'] })}
                  >
                    <option value="">Not sure</option>
                    {STEP_AUTOS.map((a) => (
                      <option key={a} value={a}>
                        {LEVEL_LABEL[a]}
                      </option>
                    ))}
                  </select>
                  <Button variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move step ${i + 1} up`}>
                    <ArrowUp size={20} aria-hidden />
                  </Button>
                  <Button variant="ghost" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move step ${i + 1} down`}>
                    <ArrowDown size={20} aria-hidden />
                  </Button>
                  <Button variant="ghost" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Remove step ${i + 1}`}>
                    <Trash2 size={20} aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <Button
            variant="secondary"
            onClick={() => {
              setRows((rs) => [...rs, { key: next, title: '', skills: [] }]);
              setNext(next + 1);
            }}
          >
            <Plus size={20} aria-hidden /> Add a step
          </Button>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()}>Review changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
