import type {DataType} from './types.ts';

// private property
const _keyStr = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';

/**
 * Encode a binary string / byte array as base64.
 */
export function encode(input: DataType): string {
    const output: string[] = [];
    let chr1: number, chr2: number, chr3: number, enc1: number, enc2: number, enc3: number, enc4: number;
    let i = 0,
        len: number,
        remainingBytes: number;

    const isArray = typeof input !== 'string';
    if (isArray) {
        len = input.length;
    } else {
        len = (input as string).length;
    }

    while (i < len) {
        remainingBytes = len - i;

        if (!isArray) {
            const str = input as string;
            chr1 = str.charCodeAt(i++);
            chr2 = i < len ? str.charCodeAt(i++) : 0;
            chr3 = i < len ? str.charCodeAt(i++) : 0;
        } else {
            const bytes = input as number[] | Uint8Array;
            chr1 = bytes[i++]!;
            chr2 = i < len ? bytes[i++]! : 0;
            chr3 = i < len ? bytes[i++]! : 0;
        }

        enc1 = chr1 >> 2;
        enc2 = ((chr1 & 3) << 4) | (chr2 >> 4);
        enc3 = remainingBytes > 1 ? ((chr2 & 15) << 2) | (chr3 >> 6) : 64;
        enc4 = remainingBytes > 2 ? chr3 & 63 : 64;

        output.push(
            _keyStr.charAt(enc1) +
                _keyStr.charAt(enc2) +
                _keyStr.charAt(enc3) +
                _keyStr.charAt(enc4)
        );
    }

    return output.join('');
}

/**
 * Decode base64 content into a byte array.
 */
export function decode(input: string): Uint8Array {
    let chr1: number, chr2: number, chr3: number;
    let enc1: number, enc2: number, enc3: number, enc4: number;
    let i = 0,
        resultIndex = 0;

    const dataUrlPrefix = 'data:';

    if (input.slice(0, dataUrlPrefix.length) === dataUrlPrefix) {
        // This is a common error: people give a data url
        // (data:image/png;base64,iVBOR...) with a {base64: true} and
        // wonders why things don't work.
        // We can detect that the string input looks like a data url but we
        // *can't* be sure it is one: removing everything up to the comma would
        // be too dangerous.
        throw new Error('Invalid base64 input, it looks like a data url.');
    }

    input = input.replace(/[^A-Za-z0-9+/=]/g, '');

    let totalLength = (input.length * 3) / 4;
    if (input.charAt(input.length - 1) === _keyStr.charAt(64)) {
        totalLength--;
    }
    if (input.charAt(input.length - 2) === _keyStr.charAt(64)) {
        totalLength--;
    }
    if (totalLength % 1 !== 0) {
        // totalLength is not an integer, the length does not match a valid
        // base64 content.
        throw new Error('Invalid base64 input, bad content length.');
    }
    const output = new Uint8Array(totalLength | 0);

    while (i < input.length) {
        enc1 = _keyStr.indexOf(input.charAt(i++));
        enc2 = _keyStr.indexOf(input.charAt(i++));
        enc3 = _keyStr.indexOf(input.charAt(i++));
        enc4 = _keyStr.indexOf(input.charAt(i++));

        chr1 = (enc1 << 2) | (enc2 >> 4);
        chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
        chr3 = ((enc3 & 3) << 6) | enc4;

        output[resultIndex++] = chr1;

        if (enc3 !== 64) {
            output[resultIndex++] = chr2;
        }
        if (enc4 !== 64) {
            output[resultIndex++] = chr3;
        }
    }

    return output;
}
