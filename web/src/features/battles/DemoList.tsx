import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { loadDemoIndex } from '@/viewer/loader';
import type { DemoEntry } from '@/viewer/loader';

export function DemoList() {
  const [demos, setDemos] = useState<DemoEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadDemoIndex().then(setDemos, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <h1 className="text-xl font-semibold">Cosmica battles</h1>
      <p className="text-sm text-muted-foreground">Demo battles fought by the battle engine with the game's real ship designs. Pick one to watch.</p>
      {error !== null && <p className="text-sm text-red-400">Could not load the list: {error}</p>}
      <div className="grid gap-3 sm:grid-cols-2" data-testid="demos">
        {demos?.map((d) => (
          <Link key={d.id} to={`/battle/${d.id}`}>
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  {d.title}
                  <Badge variant="secondary">{d.ships} ships</Badge>
                </CardTitle>
                <CardDescription>{d.description}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
      <h2 className="pt-4 text-sm font-medium text-muted-foreground">Development</h2>
      <div className="flex flex-wrap gap-2 text-xs">
        {demos?.map((d) => (
          <Link key={d.id} to={`/dev/compare/${d.id}`} className="rounded border border-border px-2 py-1 hover:bg-muted">
            compare {d.id}
          </Link>
        ))}
      </div>
    </main>
  );
}
