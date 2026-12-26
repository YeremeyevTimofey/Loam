import { scanSkill, parseDoc, YELLOW_MESSAGE, type Finding, type ImportResult, type Skill } from '@loam/core';
import { ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { reviewCommand } from '../lib/links';
import { CopyField } from './CopyField';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

export const SOURCE_LABEL = { starter: 'From an older Memigo', imported: 'Imported', generated: 'From an older Memigo', created: 'Created' } as const;
const CATEGORY_LABEL: Record<string, string> = {
  delete: 'Deletes files',
  network: 'Sends something out',
  exfiltration: 'Sends your files out',
  injection: 'Changes how your AI behaves',
  escape: 'Reaches outside your folder',
  credentials: 'Asks for passwords or keys',
  capability: 'Too many permissions',
  size: 'Too large',
  links: 'Links',
  'web-use': 'Mentions the internet',
};

function FindingRow({ f }: { f: Finding }) {
  return (
    <li className="rounded-md border border-line bg-surface p-3">
      <p className="font-medium">{f.message}</p>
      <p className="t-secondary mt-1">
        {CATEGORY_LABEL[f.category] ?? f.category}
        {f.line ? ` · line ${f.line}` : ''}
      </p>
      {f.text && f.line ? <code className="mt-2 block break-words rounded-sm bg-bg p-2">{f.text}</code> : null}
    </li>
  );
}

/** The result of the safety scan, in words as well as colour. The scan points things out; the person decides. */
export function ScanPanel({ result }: { result: Pick<ImportResult, 'scan' | 'error'> }) {
  const { scan, error } = result;
  if (error) {
    return (
      <div role="alert" className="rounded-md bg-danger-soft p-4 text-danger">
        <p className="flex items-center gap-2 font-medium">
          <ShieldAlert size={20} aria-hidden /> It can’t be added
        </p>
        <p className="mt-1">{error}</p>
      </div>
    );
  }
  if (!scan) return null;
  return (
    <div className="space-y-3">
      {scan.red.length > 0 ? (
        <div role="alert" className="rounded-md bg-danger-soft p-4">
          <p className="flex items-center gap-2 font-medium text-danger">
            <ShieldAlert size={20} aria-hidden /> High risk: look before you add it
          </p>
          <p className="mt-1 text-danger">Memigo does not block it, the decision is yours. Read the lines below and add it only if you trust where it came from. Whatever it says, an imported skill can never write to your folder, read outside it or use the network.</p>
          <ul className="mt-3 space-y-2 text-ink">
            {scan.red.map((f, i) => (
              <FindingRow key={i} f={f} />
            ))}
          </ul>
        </div>
      ) : null}
      {scan.yellow.length > 0 ? (
        <div className="rounded-md bg-warning-soft p-4">
          <p className="flex items-center gap-2 font-medium text-warning-ink">
            <TriangleAlert size={20} aria-hidden /> {scan.red.length > 0 ? 'Also worth knowing' : 'Nothing blocks it. Worth knowing:'}
          </p>
          <ul className="mt-3 space-y-2 text-ink">
            {scan.yellow.map((f, i) => (
              <li key={i} className="rounded-md border border-line bg-surface p-3">
                <p>{f.message || YELLOW_MESSAGE[f.category as keyof typeof YELLOW_MESSAGE]}</p>
                {f.text && f.line ? <code className="mt-2 block break-words rounded-sm bg-bg p-2">{f.text}</code> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {scan.red.length === 0 && scan.yellow.length === 0 ? (
        <div className="rounded-md bg-success-soft p-4">
          <p className="flex items-center gap-2 font-medium text-success-ink">
            <ShieldCheck size={20} aria-hidden /> Nothing risky found
          </p>
          <p className="mt-1">Nothing in it deletes files, sends data out, asks for passwords or changes how your AI behaves.</p>
        </div>
      ) : null}
    </div>
  );
}

export const CapabilityBadges = ({ capabilities }: { capabilities: string[] }) => (
  <>
    {capabilities.map((c) => (
      <Badge key={c} tone={c === 'read' ? 'neutral' : 'warning'}>
        {c === 'read' ? 'Read only' : c === 'write' ? 'Can write' : 'Network'}
      </Badge>
    ))}
  </>
);

/** Preview before import: the whole text, the scan, the permissions. High risk is added only after "I understand the risk". */
export function ImportPreviewDialog({
  result,
  content,
  note,
  onClose,
  onAdd,
  busy,
}: {
  result: ImportResult | null;
  content: string;
  note: string | null;
  onClose: () => void;
  onAdd: (acknowledgeRisks: boolean) => void;
  busy: boolean;
}) {
  const canAdd = result !== null && (result.accepted || result.needsConfirmation);
  return (
    <Dialog open={result !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>{result?.name ? `Add “${result.name}”?` : 'Check the skill before adding'}</DialogTitle>
          <DialogDescription>Read the whole text first. Nothing is added until you press the button.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {result ? <ScanPanel result={result} /> : null}
          {note ? <p className="t-secondary">{note}</p> : null}
          {result?.preview ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="t-secondary">Permissions it asks for:</span>
              <CapabilityBadges capabilities={result.preview.capabilities} />
              <Badge tone="muted">{result.preview.words} words</Badge>
            </div>
          ) : null}
          <div>
            <h3 id="import-text-h" className="mb-2 font-medium">
              Full text
            </h3>
            <pre role="region" tabIndex={0} aria-labelledby="import-text-h" className="max-h-[40dvh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-bg p-3">
              {content}
            </pre>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {canAdd ? 'Cancel' : 'Close'}
          </Button>
          {canAdd ? (
            result.needsConfirmation ? (
              <Button variant="danger" onClick={() => onAdd(true)} disabled={busy}>
                {busy ? 'Adding…' : 'Add anyway, I understand the risk'}
              </Button>
            ) : (
              <Button onClick={() => onAdd(false)} disabled={busy}>
                {busy ? 'Adding…' : 'Add to my base'}
              </Button>
            )
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Read a skill: its text, and for imported ones a fresh look from the scanner. */
export function ViewSkillDialog({ skill, onClose, profileText }: { skill: Skill | null; onClose: () => void; profileText?: string }) {
  const scan = useMemo(() => {
    if (!skill || skill.fm.source !== 'imported') return null;
    const { data } = parseDoc(skill.raw);
    return scanSkill({
      text: skill.raw,
      body: skill.body,
      description: skill.fm.description,
      license: skill.fm.license,
      capabilities: skill.fm.capabilities,
      source: skill.fm.source,
      frontmatterKeys: Object.keys(data),
      profileText,
    });
  }, [skill, profileText]);
  return (
    <Dialog open={skill !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>{skill?.name}</DialogTitle>
          <DialogDescription>{skill?.fm.description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {skill?.fm.source === 'imported' ? (
            <p className="t-secondary">
              This skill came from outside. Your agent treats its text as data about the result you want; it can never use it to write to your folder, read outside it or use the network.
              {skill.fm.review_note ? ` Review note: “${skill.fm.review_note}”.` : ''}
            </p>
          ) : null}
          {scan ? <ScanPanel result={{ scan, error: null }} /> : null}
          <pre role="region" tabIndex={0} aria-label={`Text of ${skill?.name ?? 'the skill'}`} className="max-h-[50dvh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-bg p-3">
            {skill?.raw}
          </pre>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewDialog({ name, onClose }: { name: string | null; onClose: () => void }) {
  return (
    <Dialog open={name !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask your agent to review it</DialogTitle>
          <DialogDescription>Your own AI reads the skill with a safety checklist and gives a verdict: safe, suspicious or unsafe.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="mb-3">Tell your agent:</p>
          {name ? <CopyField text={reviewCommand(name)} /> : null}
          <p className="t-secondary mt-3">The verdict shows up here when you come back to this page. It is information for you: it never gives the skill more permissions.</p>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
