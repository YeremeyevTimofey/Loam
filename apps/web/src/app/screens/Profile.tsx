import { DEFAULT_INTERVIEW, FILE, FREQUENCY_LABEL, parseInterview, planUpdateInterviewScript, type ProcessInfo } from '@loam/core';
import { Pencil, PlugZap, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConnectAgent } from '../components/ConnectAgent';
import { CopyField } from '../components/CopyField';
import { PercentBar, PipelineDots } from '../components/Pipeline';
import { ProfileEditDialog } from '../components/ProfileEditDialog';
import { ProfileMap } from '../components/ProfileMap';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { useApp } from '../context';
import { INTERVIEW_COMMAND } from '../lib/links';
import { routeUrl } from '../nav';

export const hoursText = (h: number | null) => (h === null ? 'hours a year not estimated' : `${h} h a year`);

/** One process as a quiet row: its name, its steps as dots, how much of it an agent can do, and what it costs a year. */
export function ProcessRow({ p }: { p: ProcessInfo }) {
  const { go } = useApp();
  const route = { screen: 'process', process: p.slug } as const;
  return (
    <a
      href={routeUrl(route)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(route);
      }}
      className="appear flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-line bg-surface px-4 py-3 text-ink no-underline transition-colors duration-150 hover:border-line-strong hover:no-underline"
    >
      <span className="min-w-0 flex-1 basis-56">
        <span className="block break-words font-medium">{p.fm.title}</span>
        <span className="t-secondary block">
          {FREQUENCY_LABEL[p.fm.frequency]} · {p.fm.minutes_per_run} min a run · {hoursText(p.hours)}
        </span>
      </span>
      <PipelineDots steps={p.steps} />
      {p.percent !== null ? <PercentBar percent={p.percent} /> : null}
      {p.suggestions.some((s) => s.scope === 'process') ? <Badge tone="neutral">Skill idea</Badge> : null}
      {p.stable ? <Badge tone="success">Stable</Badge> : null}
    </a>
  );
}

/** Screen 2: the person and everything around their work as a map, and how they work as a short list of pipelines. */
export function ProfileScreen() {
  const { snap, store, propose } = useApp();
  const [editing, setEditing] = useState(false);
  const [redo, setRedo] = useState(false);
  const [scriptNote, setScriptNote] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);

  // The questions come from a script saved in the folder. It is only worth offering the newest one when the folder's script is older.
  useEffect(() => {
    // Forget the last answer: it is only true for the script that was read then, and the script may have been updated since.
    setOutdated(false);
    if (!redo) return;
    let alive = true;
    void store
      .readFile(FILE.interview)
      .then((text) => parseInterview(text).version < DEFAULT_INTERVIEW.version)
      .catch(() => true)
      .then((old) => alive && setOutdated(old));
    return () => {
      alive = false;
    };
  }, [redo, store]);
  if (!snap) return null;
  const { profile, processes, context } = snap;
  const interviewDone = snap.state?.interview.status === 'complete' && processes.length > 0;
  const hours = Math.round(processes.reduce((sum, p) => sum + (p.hours ?? 0), 0));
  const ideas = processes.filter((p) => p.suggestions.some((s) => s.scope === 'process')).length;
  const filled = profile && !profile.empty;
  const first = filled && profile.fm.name ? profile.fm.name.split(' ')[0] : null;

  // The script lives in the folder; this replaces it with the version that ships with the app.
  const updateScript = async () => {
    const plan = await planUpdateInterviewScript(store);
    if (plan.changes.length === 0) {
      setScriptNote('Your interview script is already the latest version.');
      return;
    }
    setScriptNote(null);
    setRedo(false);
    await propose(plan, { title: 'Update the interview script', description: 'This replaces the questions your agent asks with the latest version. The old script is kept in your history.' });
  };

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="t-h1">{first ? `${first}’s profile` : 'Your profile'}</h1>
          {store.mode === 'demo' ? (
            <p className="t-secondary mt-2 max-w-[720px]">A fictional example: Sarah is an account manager at a 20-person agency. Click anyone on her map, open a process to see its steps, or go to Skills to see how one is made and checked.</p>
          ) : null}
          {processes.length > 0 ? (
            <p className="t-secondary mt-2">
              {processes.length} {processes.length === 1 ? 'process takes' : 'processes take'} about {hours} hours a year of your time
              {ideas > 0 ? `; ${ideas} ${ideas === 1 ? 'is' : 'are'} ready for a skill` : ''}.
            </p>
          ) : null}
        </div>
        {store.mode === 'fs' ? (
          <Button variant="secondary" onClick={() => setConnectOpen(true)}>
            <PlugZap size={20} aria-hidden /> Connect an agent
          </Button>
        ) : null}
      </div>

      {snap.invalidProcesses.length > 0 ? (
        <p role="alert" className="mb-6 rounded-md bg-warning-soft p-3 text-[15px] text-warning-ink">
          {snap.invalidProcesses.length} process file{snap.invalidProcesses.length === 1 ? ' cannot' : 's cannot'} be read and {snap.invalidProcesses.length === 1 ? 'is' : 'are'} left out: {snap.invalidProcesses[0]?.error}
        </p>
      ) : null}

      <Card className="mb-4">
        {filled ? (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="t-secondary mb-1">You</p>
              <h2 className="t-h3">{profile.fm.name || 'Your profile'}</h2>
              <p className="mt-1">
                {[profile.fm.role, profile.fm.company].filter(Boolean).join(' at ') || 'Role not set'}
                {profile.fm.industry ? <span className="t-secondary"> · {profile.fm.industry}</span> : null}
              </p>
              {profile.fm.tools.length > 0 ? (
                <p className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="t-secondary">Where you work:</span>
                  {profile.fm.tools.map((tool) => (
                    <Badge key={tool}>{tool}</Badge>
                  ))}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil size={20} aria-hidden /> Edit
              </Button>
              <Button variant="secondary" onClick={() => setRedo(true)}>
                <RotateCcw size={20} aria-hidden /> Redo interview
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="t-h3">Your profile is empty</h2>
              <p className="t-secondary mt-1">Connect your agent and run the interview: it fills in your role, your people and your processes for you.</p>
            </div>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil size={20} aria-hidden /> Fill in by hand
            </Button>
          </div>
        )}
      </Card>

      <section aria-label="Your map" className="mb-10">
        <ProfileMap entries={context.entries} />
      </section>

      {!interviewDone && snap.state !== null && processes.length === 0 ? <ConnectAgent /> : null}

      <section aria-labelledby="processes-h">
        <h2 id="processes-h" className="t-h2 mb-1">
          How you work
        </h2>
        <p className="t-secondary mb-4">Your regular work as steps. Your agent adds and changes these as it learns how you work; each dot is a step, filled when an agent can do it.</p>
        {processes.length === 0 ? (
          <Card>
            <p>No processes yet. Run the interview with your agent, or just work with it: when something regular comes up, it saves the steps here.</p>
          </Card>
        ) : (
          <div className="space-y-2">
            {processes.map((p) => (
              <ProcessRow key={p.slug} p={p} />
            ))}
          </div>
        )}
        {processes.length > 0 && !interviewDone ? <p className="t-secondary mt-4">The interview isn’t marked complete yet. You can finish it with your agent any time.</p> : null}
      </section>

      {processes.length > 0 && !interviewDone ? (
        <div className="mt-8">
          <ConnectAgent />
        </div>
      ) : null}

      <ProfileEditDialog profile={profile} open={editing} onOpenChange={setEditing} />
      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent wide>
          <DialogHeader>
            <DialogTitle>Connect an agent</DialogTitle>
            <DialogDescription>You can connect more than one. Each reads the same folder.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <ConnectAgent className="border-0 p-0 md:p-0" />
          </DialogBody>
        </DialogContent>
      </Dialog>
      <Dialog open={redo} onOpenChange={(o) => { setRedo(o); if (!o) setScriptNote(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Redo the interview</DialogTitle>
            <DialogDescription>Your agent asks the questions again and updates your profile and processes.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="mb-3">Examples, corrections and run counts of processes you already have are kept. Tell your agent:</p>
            <CopyField text={INTERVIEW_COMMAND} />
            <p className="t-secondary mt-3">When it’s done, come back here: the page updates by itself.</p>
            {scriptNote ? <p className="t-secondary mt-3">{scriptNote}</p> : null}
          </DialogBody>
          {outdated && store.mode === 'fs' ? (
            <DialogFooter className="justify-between">
              <p className="t-secondary text-[15px]">The questions come from a script saved in your folder, and it is not the newest.</p>
              <Button variant="secondary" onClick={() => void updateScript()}>
                Update interview script
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
