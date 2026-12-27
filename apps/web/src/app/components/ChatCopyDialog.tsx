import {
  buildProcessChatBundle,
  buildSkillChatBundle,
  chatNotices,
  CHAT_TOKENS_WARN,
  defaultSelection,
  renderChatText,
  type ChatBundle,
} from '@loam/core';
import { Check, Copy, Download, Info, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { copyText } from '../lib/clipboard';
import { saveBytes } from '../lib/download';
import { cn } from '../lib/cn';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

export type ChatTarget = { kind: 'process'; slug: string } | { kind: 'skill'; name: string };

type Counter = (text: string) => number;
const fmt = (n: number) => n.toLocaleString('en-GB');

/**
 * "Copy for any chat": one process or skill as a piece of text for a chat that cannot run Memigo (ChatGPT, Gemini or
 * claude.ai in a browser). The person sees exactly what will be copied, ticks what to include, and sees the size.
 * Read-only: nothing is written to the folder.
 */
export function ChatCopyDialog({ target, onClose }: { target: ChatTarget | null; onClose: () => void }) {
  const { store, today } = useApp();
  const [bundle, setBundle] = useState<ChatBundle | null>(null);
  // What goes into the text is decided once, with sensible defaults: the person only sees the result and its size.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [count, setCount] = useState<{ fn: Counter } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setBundle(null);
    setError(null);
    setCopied(false);
    setCopyFailed(false);
    if (!target) return;
    let cancelled = false;
    void (async () => {
      try {
        const next = target.kind === 'process' ? await buildProcessChatBundle(store, target.slug, today) : await buildSkillChatBundle(store, target.name, today);
        // The tokenizer is a separate chunk: only loaded when someone opens this dialog.
        const { countTokens } = await import('@loam/core/tokens');
        if (cancelled) return;
        setCount({ fn: countTokens });
        setSelected(new Set(defaultSelection(next)));
        setBundle(next);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'The text could not be prepared.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, store, today]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const text = useMemo(() => (bundle ? renderChatText(bundle, selected) : ''), [bundle, selected]);
  const notices = useMemo(() => (bundle ? chatNotices(bundle, selected) : []), [bundle, selected]);
  const tokens = useMemo(() => (count && text ? count.fn(text) : 0), [count, text]);
  const hasSecret = notices.some((n) => n.code === 'secret');
  const long = tokens > CHAT_TOKENS_WARN;

  const copy = async () => {
    const ok = await copyText(text);
    setCopyFailed(!ok);
    setCopied(ok);
    window.clearTimeout(timer.current);
    if (ok) timer.current = window.setTimeout(() => setCopied(false), 2500);
  };

  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Copy for any chat</DialogTitle>
          <DialogDescription>
            {bundle ? `“${bundle.title}” as text to paste into ChatGPT, Gemini, Grok, DeepSeek or any chat.` : 'Text to paste into ChatGPT, Gemini, Grok, DeepSeek or any chat.'} It carries your context, so the chat works your way. It is a copy: nothing is saved back.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {error ? (
            <p role="alert" className="rounded-md bg-danger-soft p-3 text-[15px] text-danger">
              {error}
            </p>
          ) : null}
          {!bundle && !error ? <p className="t-secondary">Preparing the text…</p> : null}

          {bundle ? (
            <>
              <div aria-live="polite" className={cn('flex flex-wrap items-baseline gap-x-3 rounded-md px-3 py-2', long ? 'bg-warning-soft text-warning-ink' : 'bg-bg')}>
                <span className="font-medium tabular-nums">About {fmt(tokens)} tokens</span>
                <span className="text-[15px]">
                  {long ? 'That is long. Some chats cut long text or use up their limit fast: download the file and attach it instead.' : 'Fine for any chat.'}
                </span>
              </div>

              <ul className="space-y-2" aria-label="Before you paste">
                {notices.map((n) => (
                  <li key={n.text}>
                    <div role={n.tone === 'warning' ? 'alert' : undefined} className={cn('flex gap-2 rounded-md p-3 text-[15px]', n.tone === 'warning' ? 'bg-warning-soft text-warning-ink' : 'border border-line bg-bg')}>
                      {n.tone === 'warning' ? <TriangleAlert size={20} className="shrink-0" aria-hidden /> : <Info size={20} className="shrink-0" aria-hidden />}
                      <span>{n.text}</span>
                    </div>
                  </li>
                ))}
                <li>
                  <div className="flex gap-2 rounded-md border border-line bg-bg p-3 text-[15px]">
                    <Info size={20} className="shrink-0" aria-hidden />
                    <span>Memigo sends nothing anywhere. When you paste this text, it goes to that chat’s service, so read it first.</span>
                  </div>
                </li>
              </ul>

              <div>
                <h3 id="chat-preview-h" className="mb-2 text-[15px] font-medium">
                  Exactly what will be copied
                </h3>
                <pre role="region" tabIndex={0} aria-labelledby="chat-preview-h" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-bg p-3 text-[15px]">
                  {text}
                </pre>
              </div>

              <p className="t-secondary">
                How to use it: open a new chat, paste this, then type your request. For work you repeat, save it once as the instructions of a Project (claude.ai, ChatGPT) or a Gem (Gemini).
              </p>
              {copyFailed ? (
                <p role="alert" className="rounded-md bg-warning-soft p-3 text-[15px] text-warning-ink">
                  Your browser did not allow copying. Use “Download .md” instead, or select the text above and copy it yourself.
                </p>
              ) : null}
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button variant="secondary" disabled={!bundle} onClick={() => bundle && saveBytes(bundle.filename, text, 'text/markdown;charset=utf-8')}>
            <Download size={20} aria-hidden /> Download .md
          </Button>
          <Button disabled={!bundle} onClick={() => void copy()}>
            {copied ? <Check size={20} aria-hidden /> : <Copy size={20} aria-hidden />}
            <span aria-live="polite">{copied ? 'Copied' : hasSecret ? 'Copy anyway' : 'Copy text'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
