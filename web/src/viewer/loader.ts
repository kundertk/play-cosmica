// Loading demo battles and recordings.
import type { Recording, Rules } from '@cosmica/engine';

export interface DemoEntry {
  id: string;
  title: string;
  description: string;
  ships: number;
  request: string;
  recording: string;
  rulesVersion: string;
}

const base = (): string => import.meta.env.BASE_URL;

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response;
}

export async function loadJson<T>(path: string): Promise<T> {
  return (await (await fetchOk(base() + path)).json()) as T;
}

export async function loadDemoIndex(): Promise<DemoEntry[]> {
  return (await loadJson<{ demos: DemoEntry[] }>('demos/index.json')).demos;
}

export async function loadRules(version: string): Promise<Rules> {
  return loadJson<Rules>(`demos/rules/${version}.json`);
}

/** The rules of a battle stored on the server (Arena rounds). */
export async function loadServerRules(version: string): Promise<Rules> {
  return loadJson<Rules>(`api/v1/rules/${version}`);
}

/**
 * A recording is stored as gzipped JSON. Some servers send it with `Content-Encoding: gzip` (the browser then unpacks it
 * itself, as the Vite dev server does), others as plain bytes, so look at the first two bytes (1f 8b is gzip).
 */
export async function loadRecording(path: string): Promise<Recording> {
  const bytes = new Uint8Array(await (await fetchOk(base() + path)).arrayBuffer());
  return JSON.parse(await textOf(bytes)) as Recording;
}

export async function textOf(bytes: Uint8Array): Promise<string> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}
