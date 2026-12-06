import { exportSkillFiles, planDeleteSkill, planImportSkill, type ImportResult, type Skill } from '@loam/core';
import { ClipboardCopy, ClipboardPaste, Download, Eye, FileUp, ShieldQuestion, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { ChatCopyDialog, type ChatTarget } from '../components/ChatCopyDialog';
import { CopyField } from '../components/CopyField';
import { CapabilityBadges, ImportPreviewDialog, ReviewDialog, SOURCE_LABEL, ViewSkillDialog } from '../components/SkillDialogs';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/input';
import { NewTabLink } from '../components/NewTabLink';
import { commitPlan, useApp } from '../context';
import { saveBytes } from '../lib/download';
import { repoFile } from '../lib/links';
import { readZip, writeZip } from '../lib/zip';

const MAX_FILE = 100_000;

function reviewBadge(s: Skill) {
  if (s.fm.source !== 'imported') return null;
  if (!s.fm.reviewed) return <Badge tone="warning">Not reviewed</Badge>;
  const v = s.fm.review_verdict;
  return <Badge tone={v === 'safe' ? 'success' : v === 'suspicious' ? 'warning' : v === 'unsafe' ? 'danger' : 'neutral'}>Reviewed{v ? `: ${v}` : ''}</Badge>;
}

/** Where a skill came from, in a few words. */
function origin(skill: Skill, titles: Map<string, string>): string {
  if (skill.fm.source === 'created') {
    const proc = skill.fm.process ? titles.get(skill.fm.process) : null;
    if (!proc) return 'Created';
    return skill.fm.steps?.length ? `From “${proc}”, step${skill.fm.steps.length === 1 ? '' : 's'} ${skill.fm.steps.join(', ')}` : `From “${proc}”`;
  }
  return SOURCE_LABEL[skill.fm.source];
}

function SkillCard({ skill, label, onView, onReview, onCopy }: { skill: Skill; label: string; onView: () => void; onReview: () => void; onCopy: () => void }) {
  const { store, propose } = useApp();
  const library = skill.kind === 'library';
  const download = () => saveBytes(`${skill.name}.zip`, writeZip(exportSkillFiles(skill)), 'application/zip');
  return (
    <Card className="appear">
      <div className="mb-3 min-w-0">
        <h3 className="t-h3 break-words">{skill.name}</h3>
        <p className="mt-1">{skill.fm.description || <span className="t-secondary">No description</span>}</p>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone={skill.fm.source === 'imported' ? 'warning' : 'neutral'}>{label}</Badge>
        {skill.fm.source === 'imported' ? <CapabilityBadges capabilities={skill.fm.capabilities} /> : null}
        {reviewBadge(skill)}
        {skill.fm.scanner === 'risk' ? <Badge tone="danger">Flagged</Badge> : null}
        {skill.fm.scanner === 'warn' ? <Badge tone="warning">Scan notices</Badge> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onView}>
          <Eye size={20} aria-hidden /> View
        </Button>
        <Button variant="secondary" onClick={download} aria-label={`Download ${skill.name} as a zip`}>
          <Download size={20} aria-hidden /> Download
        </Button>
        <Button variant="secondary" onClick={onCopy} aria-label={`Copy for any chat: ${skill.name}`}>
          <ClipboardCopy size={20} aria-hidden /> Copy for any chat
        </Button>
        {skill.fm.source === 'imported' && !skill.fm.reviewed ? (
          <Button variant="secondary" onClick={onReview}>
            <ShieldQuestion size={20} aria-hidden /> Ask my agent to review
          </Button>
        ) : null}
        {library ? (
          <Button
            variant="danger"
            aria-label={`Delete ${skill.name}`}
            onClick={async () => propose(await planDeleteSkill(store, skill.name), { title: `Delete “${skill.name}”`, applyLabel: 'Delete', description: 'The skill moves to your history, and the copy for your agent is removed.' })}
          >
            <Trash2 size={20} aria-hidden /> Delete
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

/** Screen 3: your skills, and how to get another one: ask your agent, or bring one that someone else made. */
export function SkillsScreen() {
  const { snap, store, today, refresh } = useApp();
  const [viewing, setViewing] = useState<Skill | null>(null);
  const [chat, setChat] = useState<ChatTarget | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [importing, setImporting] = useState<{ result: ImportResult; content: string; origin: 'file' | 'paste'; note: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  if (!snap) return null;

  const skills = [...snap.skills].sort((a, b) => a.name.localeCompare(b.name));
  const titles = new Map(snap.processes.map((p) => [p.slug, p.fm.title]));
  const example = (snap.processes.find((p) => p.linkedSkills.length === 0) ?? snap.processes[0])?.fm.title ?? 'Weekly client report';
  const profileText = snap.profile?.raw;

  const analyse = async (content: string, fileOrigin: 'file' | 'paste', note: string | null = null) => {
    setError(null);
    setMessage(null);
    const result = await planImportSkill(store, { content, origin: fileOrigin, today });
    setImporting({ result, content, origin: fileOrigin, note });
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
        if (file.size > 5_000_000) return setError('That archive is larger than 5 MB, which is too big for a skill.');
        const files = await readZip(new Uint8Array(await file.arrayBuffer()));
        const entry = files.filter((f) => /(^|\/)SKILL\.md$/i.test(f.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
        if (!entry) return setError('There is no SKILL.md in this archive. A skill is a folder with a file called SKILL.md in it.');
        const others = files.length - 1;
        const note = others > 0 ? `Only SKILL.md is imported. The ${others} other file${others === 1 ? '' : 's'} in the archive (scripts, for example) are left out.` : null;
        return await analyse(new TextDecoder().decode(entry.bytes), 'file', note);
      }
      if (file.size > MAX_FILE) return setError('That file is larger than 100 KB, which is too big for a skill.');
      await analyse(await file.text(), 'file');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file could not be read.');
    }
  };

  const add = async (acknowledgeRisks: boolean) => {
    if (!importing) return;
    setBusy(true);
    try {
      const confirmed = acknowledgeRisks ? await planImportSkill(store, { content: importing.content, origin: importing.origin, today, acknowledgeRisks: true }) : importing.result;
      if (!confirmed.accepted) {
        setImporting({ ...importing, result: confirmed });
        return;
      }
      await commitPlan(store, confirmed.plan);
      setImporting(null);
      setMessage(`Added “${confirmed.name}”. Ask your agent to review it when you can.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The skill could not be added.');
      setImporting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-8 measure !mx-0">
        <h1 className="t-h1">Skills</h1>
        <p className="t-secondary mt-2">
          A skill is a saved how-to for one kind of work. Your agent reads it before it does that work, so you never explain it again. You decide when one is made: ask your agent, or bring one someone else made. A skill works in other agents too: download it and add it there.{' '}
          <NewTabLink inline href={repoFile('docs/ARCHITECTURE.md#skills-and-the-security-model')}>
            How the safety scan works
          </NewTabLink>
          .
        </p>
      </div>

      <div aria-live="polite">
        {message ? <p className="mb-4 rounded-md bg-success-soft p-3 text-[15px] text-success-ink">{message}</p> : null}
        {error ? (
          <p role="alert" className="mb-4 rounded-md bg-danger-soft p-3 text-[15px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
      {snap.invalidSkills.length > 0 ? (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft p-3 text-[15px] text-warning-ink">
          {snap.invalidSkills.length} skill file{snap.invalidSkills.length === 1 ? ' is' : 's are'} damaged and ignored: {snap.invalidSkills[0]?.error}
        </p>
      ) : null}

      <section aria-labelledby="mine-h" className="mb-12">
        <h2 id="mine-h" className="t-h2 mb-4">
          Your skills
        </h2>
        {skills.length === 0 ? (
          <Card>
            <p className="mb-2">No skills yet. A skill is made when you ask for one, from a whole process or from one step of it. Tell your agent:</p>
            <CopyField text={`Make a skill for my ${example.charAt(0).toLowerCase()}${example.slice(1)}`} />
          </Card>
        ) : (
          <div className="grid gap-4 min-[900px]:grid-cols-2">
            {skills.map((s) => (
              <SkillCard
                key={s.path}
                skill={s}
                label={origin(s, titles)}
                onView={() => setViewing(s)}
                onReview={() => setReviewing(s.name)}
                onCopy={() => setChat(s.kind === 'process' ? { kind: 'process', slug: s.name } : { kind: 'skill', name: s.name })}
              />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="add-h">
        <h2 id="add-h" className="t-h2 mb-4">
          Get another skill
        </h2>
        {skills.length > 0 ? (
          <Card className="mb-4">
            <h3 className="t-h3 mb-1">Ask your agent to make one</h3>
            <p className="mb-3">For a whole process or for one step of it. Your agent writes it from what you told it, and you see it here.</p>
            <CopyField text={`Make a skill for my ${example.charAt(0).toLowerCase()}${example.slice(1)}`} />
          </Card>
        ) : null}
        <Card>
          <h3 className="t-h3 mb-1">Import one you found</h3>
          <p className="t-secondary mb-4">A skill is a folder with a SKILL.md in it. Bring the file, the .zip or the pasted text. A scan points out anything risky (deleting files, sending data out, asking for passwords, changing how your AI behaves) and you decide. An imported skill can never write to your folder, read outside it or use the network.</p>
          <div className="flex flex-wrap gap-2">
            <input ref={fileInput} type="file" accept=".md,.zip,text/markdown,text/plain,application/zip" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp size={20} aria-hidden /> Import from file
            </Button>
            <Button variant="secondary" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste size={20} aria-hidden /> Paste text
            </Button>
          </div>
        </Card>
      </section>

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Paste a skill</DialogTitle>
            <DialogDescription>Paste the whole file, starting with the header between two --- lines.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-1">
            <Label htmlFor="paste">Skill text</Label>
            <Textarea id="paste" value={pasted} onChange={(e) => setPasted(e.target.value)} className="min-h-64" placeholder={'---\nname: my-skill\ndescription: What it does and when to use it\nlicense: MIT\n---\n\nThe instructions…'} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPasteOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pasted.trim() === ''}
              onClick={async () => {
                setPasteOpen(false);
                await analyse(pasted, 'paste');
              }}
            >
              Check it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImportPreviewDialog result={importing?.result ?? null} content={importing?.content ?? ''} note={importing?.note ?? null} onClose={() => setImporting(null)} onAdd={(ack) => void add(ack)} busy={busy} />
      <ViewSkillDialog skill={viewing} onClose={() => setViewing(null)} profileText={profileText} />
      <ReviewDialog name={reviewing} onClose={() => setReviewing(null)} />
      <ChatCopyDialog target={chat} onClose={() => setChat(null)} />
    </div>
  );
}
