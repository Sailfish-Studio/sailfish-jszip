import type {DataType} from './types.ts';

/**
 * The following functions come from pako, from pako/lib/zlib/crc32.js
 * released under the MIT license, see pako https://github.com/nodeca/pako/
 */

// Use ordinary array, since untyped makes no boost here
function makeTable(): number[] {
    const table: number[] = [];

    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c;
    }

    return table;
}

// Create table on load. Just 255 signed longs. Not a problem.
const crcTable = makeTable();

function crc32(crc: number, buf: DataType, len: number, pos: number): number {
    const table = crcTable;
    const end = pos + len;

    crc = crc ^ -1;

    for (let i = pos; i < end; i++) {
        crc = (crc >>> 8) ^ (table[(crc ^ (buf as Uint8Array)[i]!) & 0xff] as number);
    }

    return crc ^ -1; // >>> 0;
}

// That's all for the pako functions.

/**
 * Compute the crc32 of a string.
 * This is almost the same as the function crc32, but for strings. Using the
 * same function for the two use cases leads to horrible performances.
 */
function crc32str(crc: number, str: string, len: number, pos: number): number {
    const table = crcTable;
    const end = pos + len;

    crc = crc ^ -1;

    for (let i = pos; i < end; i++) {
        crc = (crc >>> 8) ^ (table[(crc ^ str.charCodeAt(i)) & 0xff] as number);
    }

    return crc ^ -1; // >>> 0;
}

/**
 * Compute the CRC32 of the given data.
 * @param input the data to compute the CRC of.
 * @param crc the starting value of the crc.
 * @return the computed crc32.
 */
export default function crc32wrapper(input: DataType, crc?: number): number {
    if (typeof input === 'undefined' || !input.length) {
        return 0;
    }

    const start = (crc ?? 0) | 0;
    if (typeof input === 'string') {
        return crc32str(start, input, input.length, 0);
    } else {
        return crc32(start, input, input.length, 0);
    }
}
