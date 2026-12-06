import { effectiveChanges, type HistoryEntry, type Plan } from '@loam/core';
import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Copies for agents and Loam's own bookkeeping are not what the person changed; they follow along. */
const hidden = (path: string) => /^(\.claude|\.agents|\.loam)\//.test(path);

/** A path as a person would say it. */
function label(path: string): string {
  const process = /^processes\/([^/]+)\/(process|corrections)\.md$/.exec(path);
  if (process) return process[2] === 'corrections' ? `Corrections of “${process[1]}”` : `Process “${process[1]}”`;
  const example = /^processes\/([^/]+)\/examples\//.exec(path);
  if (example) return `An example of “${example[1]}”`;
  const skill = /^(?:skills|processes)\/([^/]+)\/SKILL\.md$/.exec(path);
  if (skill) return `Skill “${skill[1]}”`;
  const context = /^context\/(people|entities|goals|metrics|glossary)\.md$/.exec(path);
  if (context) return { people: 'People', entities: 'Clients, projects and systems', goals: 'Goals', metrics: 'Metrics', glossary: 'Terms' }[context[1] as 'people'];
  if (path === 'profile.md') return 'Your profile';
  if (path === 'AGENTS.md') return 'The instructions for your agent';
  return path;
}

interface Change {
  time: string;
  /** The earliest copy of each file in the change: the version from before it. */
  entries: HistoryEntry[];
}

/** One thing your agent or you did often touches several files within a moment: they are one change. */
function group(entries: HistoryEntry[]): Change[] {
  const changes: { time: string; at: number; entries: HistoryEntry[] }[] = [];
  for (const e of entries.filter((x) => !hidden(x.originalPath))) {
    const at = new Date(e.timestamp).getTime();
    const last = changes[changes.length - 1];
    if (last && last.at - at <= 5000) last.entries.push(e);
    else changes.push({ time: e.timestamp, at, entries: [e] });
  }
  return changes.map((c) => {
    const oldest = new Map<string, HistoryEntry>();
    for (const e of c.entries) {
      const have = oldest.get(e.originalPath);
      if (!have || e.timestamp < have.timestamp) oldest.set(e.originalPath, e);
    }
    return { time: c.time, entries: [...oldest.values()] };
  });
}

const title = (c: Change): string => {
  const names = [...new Set(c.entries.map((e) => label(e.originalPath)))];
  return names.length <= 2 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
};

/** The change log: what changed, when, and a way back that shows a diff first. */
export function HistoryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { store, propose } = useApp();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setEntries(null);
    void store.listHistory().then(setEntries);
  }, [open, store]);

  const changes = entries ? group(entries) : null;

  const restore = async (change: Change) => {
    const files = await Promise.all(
      change.entries.map(async (entry) => ({
        path: entry.originalPath,
        before: (await store.exists(entry.originalPath)) ? await store.readFile(entry.originalPath) : null,
        after: await store.readFile(entry.path),
      })),
    );
    const plan: Plan = {
      changes: effectiveChanges(files.map((f) => ({ ...f, reason: `Go back to the version from ${when(change.time)}` }))),
      audit: [],
      notes: [],
    };
    if (plan.changes.length === 0) {
      setEntries(await store.listHistory());
      return;
    }
    onOpenChange(false);
    await propose(plan, { title: 'Restore an earlier version', description: 'The version you have now is kept in history too, so you can undo this.', applyLabel: 'Restore' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change history</DialogTitle>
          <DialogDescription>Before Loam changes a file, it keeps a copy of the old version. Pick a change to go back to how things were before it.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {changes === null ? (
            <p className="t-secondary">Reading the history…</p>
          ) : changes.length === 0 ? (
            <p className="t-secondary">Nothing here yet. Once something changes, the version before the change shows up here.</p>
          ) : (
            <>
              <Button className="mb-4" onClick={() => void restore(changes[0]!)}>
                <RotateCcw size={20} aria-hidden /> Undo the last change
              </Button>
              <ul className="divide-y divide-line">
                {changes.slice(0, 40).map((c) => (
                  <li key={c.time} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <div className="break-words text-[15px] font-medium">{title(c)}</div>
                      <div className="t-secondary">Before the change at {when(c.time)}</div>
                    </div>
                    <Button variant="secondary" onClick={() => void restore(c)}>
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
              {changes.length > 40 ? <p className="t-secondary mt-3">Showing the 40 most recent of {changes.length} changes.</p> : null}
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
