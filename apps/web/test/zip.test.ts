import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readZip, writeZip } from '../src/app/lib/zip';
import { withinTime } from '../src/app/store/folder';

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('a skill as a zip (apps/web/src/app/lib/zip.ts)', () => {
  it('writes a folder with one SKILL.md and reads the same thing back, including non-English text', async () => {
    const files = [{ path: 'weekly-report/SKILL.md', text: '---\nname: weekly-report\ndescription: Пишет недельный отчёт\n---\n\n# Отчёт\n\nШаги и правила.\n' }];
    const back = await readZip(writeZip(files));
    expect(back.map((f) => f.path)).toEqual(['weekly-report/SKILL.md']);
    expect(text(back[0]!.bytes)).toBe(files[0]!.text);
  });

  it('keeps several files apart and in order', async () => {
    const files = [
      { path: 'a/SKILL.md', text: 'one' },
      { path: 'a/references/notes.md', text: 'two' },
      { path: 'a/empty.txt', text: '' },
    ];
    const back = await readZip(writeZip(files));
    expect(back.map((f) => [f.path, text(f.bytes)])).toEqual(files.map((f) => [f.path, f.text]));
  });

  it('opens a zip made by another tool, which compresses with deflate', async () => {
    // one entry, method 8, as a zip tool would write it
    const name = new TextEncoder().encode('tone-checker/SKILL.md');
    const body = new TextEncoder().encode('---\nname: tone-checker\ndescription: Checks the tone of a draft\n---\n\nRead the draft.\n'.repeat(20));
    const packed = deflateRawSync(body);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 8, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, body.length, true);
    local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(10, 8, true);
    central.setUint32(20, packed.length, true);
    central.setUint32(24, body.length, true);
    central.setUint16(28, name.length, true);
    const start = 30 + name.length + packed.length;
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, 1, true);
    end.setUint16(10, 1, true);
    end.setUint32(12, 46 + name.length, true);
    end.setUint32(16, start, true);
    const parts = [new Uint8Array(local.buffer), name, packed, new Uint8Array(central.buffer), name, new Uint8Array(end.buffer)];
    const zip = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      zip.set(p, at);
      at += p.length;
    }
    const back = await readZip(zip);
    expect(back.map((f) => f.path)).toEqual(['tone-checker/SKILL.md']);
    expect(text(back[0]!.bytes)).toBe(text(body));
  });

  it('says plainly when the file is not a zip or is damaged', async () => {
    await expect(readZip(new TextEncoder().encode('# Not a zip'))).rejects.toThrow(/not a zip file/);
    const zip = writeZip([{ path: 'a/SKILL.md', text: 'x' }]);
    zip[zip.length - 22 + 16] = 0xff; // the directory now points outside the file
    await expect(readZip(zip)).rejects.toThrow(/damaged/);
  });
});

describe('the browser storage a page waits for (apps/web/src/app/store/folder.ts)', () => {
  it('gives the answer when storage answers, and the fallback when it fails or never answers', async () => {
    expect(await withinTime(Promise.resolve('saved folder'), null)).toBe('saved folder');
    expect(await withinTime(Promise.reject(new Error('blocked')), null)).toBeNull();
    const started = Date.now();
    expect(await withinTime(new Promise<string>(() => undefined), 'nothing saved', 80)).toBe('nothing saved');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
