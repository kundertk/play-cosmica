import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import type { DesignOut } from '@/api/client';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { errorText, useAsync } from '@/lib/useAsync';
import { DesignStatsChips, useDesignBrowser } from './DesignBrowser';

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The stock designs and your own library: /designs. */
export function DesignsPage() {
  const designs = useAsync(() => api.designs());
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function act(action: () => Promise<unknown>) {
    setProblem(null);
    setNotice(null);
    try {
      await action();
      await designs.reload();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  async function copyAndEdit(id: string) {
    setCopying(id);
    setProblem(null);
    try {
      const copy = await api.duplicateDesign(id);
      navigate(`/designs/${encodeURIComponent(copy.id)}`);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setCopying(null);
    }
  }

  async function importFile(file: File) {
    await act(async () => {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error('That file is not a design file (it is not JSON).');
      }
      const done = await api.importDesigns(data);
      setNotice(`Imported ${done.imported.length} design${done.imported.length === 1 ? '' : 's'}.`);
    });
  }

  const mine = designs.data?.filter((d) => !d.stock) ?? [];
  const browser = useDesignBrowser(designs.data ?? []);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Designs</h1>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => navigate('/designs/new/ship')}>New ship</Button>
          <Button size="sm" variant="outline" onClick={() => navigate('/designs/new/drone')}>New drone</Button>
          <span title={mine.length === 0 ? 'Save or copy a design before exporting.' : 'Export your saved designs'}><Button size="sm" variant="outline" disabled={mine.length === 0} onClick={() => void act(async () => download('cosmica-designs.json', await api.exportDesigns()))}>Export all</Button></span>
          <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>Import</Button>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label="Design file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>
      </div>
      {designs.error && <p role="alert" className="text-sm text-red-400">{designs.error}</p>}
      {problem && <p role="alert" className="text-sm text-red-400">{problem}</p>}
      {notice && <p role="status" className="text-sm text-green-400">{notice}</p>}
      <p className="text-sm text-muted-foreground">Import accepts a Cosmica design library JSON file exported from this screen.</p>
      {browser.controls}

      <h2 className="text-sm font-medium text-muted-foreground">Your designs</h2>
      <div className="space-y-2" data-testid="my-designs">
        {browser.visible.filter((d) => !d.stock).map((d) => <DesignRow key={d.id} design={d} act={act} copying={copying} onCopy={() => void copyAndEdit(d.id)}
          onExport={() => void act(async () => download(`${d.name}.json`, await api.exportDesigns([d.id])))} />)}
        {designs.data && mine.length === 0 && <p className="text-sm text-muted-foreground">None yet. Start a new design, or copy a stock one.</p>}
      </div>

      <h2 className="text-sm font-medium text-muted-foreground">Stock designs</h2>
      <div className="space-y-2" data-testid="stock-designs">
        {browser.visible.filter((d) => d.stock).map((d) => <DesignRow key={d.id} design={d} act={act} copying={copying} onCopy={() => void copyAndEdit(d.id)} />)}
        {designs.data && browser.visible.length === 0 && <p className="text-sm text-muted-foreground">No designs match these filters.</p>}
      </div>
    </div>
  );
}

function DesignRow({ design, act, copying, onCopy, onExport }: {
  design: DesignOut;
  act: (a: () => Promise<unknown>) => Promise<void>;
  copying: string | null;
  onCopy: () => void;
  onExport?: () => void;
}) {
  const editPath = `/designs/${encodeURIComponent(design.id)}`;
  return (
    <Card size="sm" data-testid="design-row">
      <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Link to={editPath} className="font-medium underline-offset-2 hover:underline">{design.name}</Link>
        <span className="text-muted-foreground">{design.hull_name}</span>
        <Badge variant="secondary">{design.kind}</Badge>
        {design.ok ? <span className="tabular-nums">Battle Value {design.battle_value}</span> : <Badge variant="destructive">not valid</Badge>}
        <DesignStatsChips design={design} excludesDrones />
        <span className="flex-1" />
        {!design.stock && <Link className={buttonVariants({ size: 'xs' })} to={editPath} aria-label={`Edit ${design.name}`}>Edit</Link>}
        <Button size="xs" variant="outline" disabled={copying !== null} onClick={onCopy}>
          {copying === design.id ? 'Copying…' : 'Copy and edit'}
        </Button>
        {onExport && <Button size="xs" variant="outline" onClick={onExport}>Export</Button>}
        {!design.stock && (
          <Button size="xs" variant="destructive" onClick={() => { if (window.confirm(`Delete "${design.name}"?`)) void act(() => api.deleteDesign(design.id)); }}>Delete</Button>
        )}
      </CardContent>
    </Card>
  );
}
