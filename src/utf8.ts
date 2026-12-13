import * as utils from './utils.ts';
import type {DataType, WorkerChunk} from './types.ts';
import {GenericWorker} from './stream/GenericWorker.ts';

/**
 * UTF-8 handling. The runtime has had native `TextEncoder` / `TextDecoder`
 * since forever, so the old pako string helpers (and their chunk-boundary
 * splitting logic) are replaced by the streaming decoder.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {
    // Keep a leading byte order mark, matching the previous pako based
    // implementation (and Node's Buffer#toString).
    ignoreBOM: true
});

/**
 * Transform a javascript string into an array of bytes, UTF-8 encoded.
 */
export function utf8encode(str: string): Uint8Array {
    return encoder.encode(str);
}

/**
 * Transform a bytes array (or a representation) representing an UTF-8 encoded
 * string into a javascript string.
 */
export function utf8decode(buf: DataType): string {
    const data = utils.transformTo('uint8array', buf) as Uint8Array;
    return decoder.decode(data);
}

/**
 * A worker to decode utf8 encoded binary chunks into string chunks.
 */
export class Utf8DecodeWorker extends GenericWorker {
    private _streamDecoder: TextDecoder;

    constructor() {
        super('utf-8 decode');
        this._streamDecoder = new TextDecoder('utf-8', {ignoreBOM: true});
    }

    override processChunk(chunk: WorkerChunk): void {
        const data = utils.transformTo('uint8array', chunk.data) as Uint8Array;
        this.push({
            data: this._streamDecoder.decode(data, {stream: true}),
            meta: chunk.meta
        });
    }

    override flush(): void {
        // Flush any incomplete sequence left in the decoder.
        this.push({
            data: this._streamDecoder.decode(),
            meta: {}
        });
    }
}

/**
 * A worker to encode string chunks into utf8 encoded binary chunks.
 */
export class Utf8EncodeWorker extends GenericWorker {
    constructor() {
        super('utf-8 encode');
    }

    override processChunk(chunk: WorkerChunk): void {
        this.push({
            data: utf8encode(chunk.data as string),
            meta: chunk.meta
        });
    }
}
