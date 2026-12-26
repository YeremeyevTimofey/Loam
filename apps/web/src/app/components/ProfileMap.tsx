import { CONTEXT_FILE, CONTEXT_LABEL, planUpsertContext, type ContextEntry, type ContextKind } from '@loam/core';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input, Textarea } from './ui/input';
import { Label } from './ui/label';

interface Group {
  id: string;
  title: string;
  hint: string;
  kinds: ContextKind[];
  /** What a new entry in this group is, so the person only types its name. */
  addKind: ContextKind;
}

export const GROUPS: Group[] = [
  { id: 'people', title: 'People', hint: 'Colleagues, managers and the people you deal with. Your agent adds them when you mention them.', kinds: ['people'], addKind: 'people' },
  { id: 'places', title: 'Clients, projects and systems', hint: 'The names that come up in your work, and what to know about each.', kinds: ['entities'], addKind: 'entities' },
  { id: 'aims', title: 'Goals and metrics', hint: 'What you are working towards and the numbers you are measured on.', kinds: ['goals', 'metrics'], addKind: 'goals' },
  { id: 'terms', title: 'Terms', hint: 'Words and abbreviations an outsider would not know.', kinds: ['glossary'], addKind: 'glossary' },
];

const kindLabel = (e: ContextEntry) => e.label || (e.kind === 'metrics' ? 'metric' : e.kind === 'goals' ? 'goal' : '');

/** One entry as a small button: its name, what it is, and the start of the notes. Opens the editor. */
function Chip({ entry, onOpen }: { entry: ContextEntry; onOpen: (e: ContextEntry) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-left transition-colors duration-150 hover:border-line-strong"
      >
        <span className="block break-words font-medium">{entry.name}</span>
        {kindLabel(entry) ? <span className="t-secondary block break-words">{kindLabel(entry)}</span> : null}
        {entry.notes ? <span className="mt-1 line-clamp-2 break-words text-[15px]">{entry.notes}</span> : null}
      </button>
    </li>
  );
}

/** The person at the centre, and everything around their work in four groups. Click an entry to change or remove it. */
export function ProfileMap({ entries }: { entries: ContextEntry[] }) {
  const [editing, setEditing] = useState<{ entry: ContextEntry | null; kind: ContextKind } | null>(null);
  return (
    <>
      <div className="grid gap-4 min-[760px]:grid-cols-2 min-[1100px]:grid-cols-4">
        {GROUPS.map((g) => {
          const items = entries.filter((e) => g.kinds.includes(e.kind));
          return (
            <section key={g.id} aria-labelledby={`map-${g.id}`} className="rounded-lg border border-line bg-bg p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 id={`map-${g.id}`} className="t-h3">
                  {g.title} <span className="t-secondary font-normal">{items.length}</span>
                </h3>
                <Button variant="ghost" onClick={() => setEditing({ entry: null, kind: g.addKind })} aria-label={`Add to ${g.title}`}>
                  <Plus size={20} aria-hidden />
                </Button>
              </div>
              {items.length === 0 ? (
                <p className="t-secondary">{g.hint}</p>
              ) : (
                <ul className="m-0 list-none space-y-2 p-0">
                  {items.map((e) => (
                    <Chip key={`${e.kind}-${e.name}`} entry={e} onOpen={(entry) => setEditing({ entry, kind: entry.kind })} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <EntryDialog state={editing} onClose={() => setEditing(null)} />
    </>
  );
}

/** Add, change or remove one entry. The change is shown as a diff before anything is saved, like every change. */
function EntryDialog({ state, onClose }: { state: { entry: ContextEntry | null; kind: ContextKind } | null; onClose: () => void }) {
  const { store, propose } = useApp();
  const [form, setForm] = useState({ name: '', label: '', notes: '', aliases: '' });
  const [error, setError] = useState<string | null>(null);
  const kind = state?.kind ?? 'people';
  const isNew = state !== null && state.entry === null;

  useEffect(() => {
    if (!state) return;
    setError(null);
    const e = state.entry;
    setForm({ name: e?.name ?? '', label: e?.label ?? '', notes: e?.notes ?? '', aliases: e?.aliases.join(', ') ?? '' });
  }, [state]);

  const submit = async (remove: boolean) => {
    if (!state) return;
    if (!remove && !form.name.trim()) return setError('Give it a name.');
    try {
      const result = await planUpsertContext(
        store,
        {
          kind,
          name: form.name.trim(),
          label: kind === 'glossary' ? undefined : form.label.trim(),
          notes: form.notes.trim(),
          aliases: form.aliases.split(',').map((a) => a.trim()).filter(Boolean),
          remove,
        },
        remove ? 'Removed in the Memigo app' : 'Changed in the Memigo app',
      );
      if (result.action === 'unchanged' || result.action === 'missing') {
        setError(result.action === 'unchanged' ? 'Nothing changed.' : 'That entry is no longer there. Refresh and try again.');
        return;
      }
      onClose();
      await propose(result.plan, { title: remove ? `Remove “${form.name.trim()}”` : isNew ? `Add “${form.name.trim()}”` : `Change “${form.name.trim()}”`, applyLabel: remove ? 'Remove' : undefined });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved.');
    }
  };

  const copy = CONTEXT_LABEL[kind];
  return (
    <Dialog open={state !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? `Add to ${copy.title.toLowerCase()}` : form.name || copy.title}</DialogTitle>
          <DialogDescription>{isNew ? copy.intro : `Saved in ${CONTEXT_FILE[kind]}. You will see exactly what changes before anything is saved.`}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="e-name">Name</Label>
            <Input id="e-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} readOnly={!isNew} autoComplete="off" />
          </div>
          {kind !== 'glossary' ? (
            <div className="space-y-1">
              <Label htmlFor="e-label">What it is</Label>
              <Input id="e-label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={copy.default || undefined} autoComplete="off" />
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="e-notes">{kind === 'glossary' ? 'What it means' : 'What to keep in mind'}</Label>
            <Textarea id="e-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-24" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="e-aliases">Other names (separated by commas)</Label>
            <Input id="e-aliases" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} autoComplete="off" />
          </div>
          {error ? (
            <p role="alert" className="rounded-md bg-danger-soft p-3 text-[15px] text-danger">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          {!isNew ? (
            <Button variant="danger" onClick={() => void submit(true)} className="mr-auto">
              Remove
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit(false)}>Review changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

