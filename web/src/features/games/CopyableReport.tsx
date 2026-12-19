import { useEffect, useRef, useState } from 'react';

/** Display a report and let the user copy it even when clipboard access is unavailable. */
export function CopyableReport({ title, lines }: { title: string; lines: string[] }) {
  const [feedback, setFeedback] = useState('');
  const [manual, setManual] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = [title, ...lines].join('\n');
  useEffect(() => {
    if (manual) { field.current?.focus(); field.current?.select(); }
  }, [manual]);
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setManual(false); setFeedback('Copied');
    } catch {
      if (manual) { field.current?.focus(); field.current?.select(); }
      setManual(true); setFeedback('Text selected; copy it manually.');
    }
  }
  return <div className="space-y-2 pt-2 text-sm">
    <div className="flex flex-wrap items-center gap-2"><button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => void copy()}>Copy report</button><span role="status">{feedback}</span></div>
    {manual && <textarea ref={field} aria-label={`${title} copy text`} readOnly value={text} rows={6} className="w-full rounded border bg-transparent p-2 font-mono text-xs" />}
    <div>{lines.map((line, index) => <p className="whitespace-pre-wrap break-words" key={index}>{line}</p>)}</div>
  </div>;
}
