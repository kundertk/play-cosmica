import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { textOf } from '../src/viewer/loader';

describe('reading a recording file', () => {
  it('unpacks gzipped bytes', async () => {
    expect(await textOf(new Uint8Array(gzipSync('{"a":1}')))).toBe('{"a":1}');
  });
  it('takes bytes the browser already unpacked as they are', async () => {
    expect(await textOf(new TextEncoder().encode('{"a":1}'))).toBe('{"a":1}');
  });
});
