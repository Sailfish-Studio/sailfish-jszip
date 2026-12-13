import {Readable} from 'readable-stream';

/** The platform support flags exposed as `JSZip.support`. */
export interface Support {
    base64: boolean;
    array: boolean;
    string: boolean;
    arraybuffer: boolean;
    nodebuffer: boolean;
    uint8array: boolean;
    blob: boolean;
    nodestream: boolean;
    [key: string]: boolean;
}

export const base64 = true;
export const array = true;
export const string = true;
export const arraybuffer = typeof ArrayBuffer !== 'undefined' && typeof Uint8Array !== 'undefined';
export const nodebuffer = typeof Buffer !== 'undefined';
// Contains true if JSZip can read/generate Uint8Array, false otherwise.
export const uint8array = typeof Uint8Array !== 'undefined';

let blobValue = false;
if (typeof Blob !== 'undefined') {
    try {
        blobValue = new Blob([new ArrayBuffer(0)], {
            type: 'application/zip'
        }).size === 0;
    } catch {
        blobValue = false;
    }
}
export const blob = blobValue;
// `nodebuffer` support is required for the Node.js stream adapters. In the
// browser, readable-stream still provides `Readable`, so this is always true.
export const nodestream = typeof Readable === 'function';

const support: Support = {
    base64,
    array,
    string,
    arraybuffer,
    nodebuffer,
    uint8array,
    blob,
    nodestream
};

export default support;
