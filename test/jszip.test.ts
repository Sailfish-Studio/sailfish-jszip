import {describe, expect, it} from 'vitest';
import JSZip from '../src/index.ts';

const toBytes = async (zip: JSZip): Promise<Uint8Array> => new Uint8Array(await zip.generateAsync({type: 'uint8array'}));

describe('JSZip', () => {
    it('compresses and decompresses a file', async () => {
        const zip = new JSZip();
        zip.file('hello.txt', 'hello world');
        const bytes = await toBytes(zip);

        const reopened = await JSZip.loadAsync(bytes);
        expect(await reopened.file('hello.txt')!.async('string')).toBe('hello world');
    });

    it('keeps directories and multiple files', async () => {
        const zip = new JSZip();
        zip.folder('nested')!.file('a.txt', 'a');
        zip.file('b.txt', 'b');
        const reopened = await JSZip.loadAsync(await toBytes(zip));

        expect(await reopened.file('nested/a.txt')!.async('string')).toBe('a');
        expect(await reopened.file('b.txt')!.async('string')).toBe('b');
        expect(Object.keys(reopened.files).sort()).toEqual(['b.txt', 'nested/', 'nested/a.txt']);
    });

    it('loads from and generates an ArrayBuffer', async () => {
        const zip = new JSZip();
        zip.file('data.bin', new Uint8Array([1, 2, 3]));
        const buffer = await zip.generateAsync({type: 'arraybuffer'});

        const reopened = await JSZip.loadAsync(buffer);
        expect(await reopened.file('data.bin')!.async('uint8array')).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('round-trips a binary string document', async () => {
        const source = new JSZip();
        source.file('x.txt', 'binary');
        const binary = await source.generateAsync({type: 'string'});
        const reopened = await JSZip.loadAsync(binary);
        expect(await reopened.file('x.txt')!.async('string')).toBe('binary');
    });
});
