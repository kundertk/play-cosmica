import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const dir = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'schema', 'fixtures');

/** Reads a JSON file from schema/fixtures (real battles exported from the Python server). */
export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(dir, name), 'utf8')) as T;
}

export const BATTLES = ['even-2v2', 'lopsided-with-transports'] as const;
