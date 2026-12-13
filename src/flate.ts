import {Deflate, Inflate} from 'pako';
import * as utils from './utils.ts';
import type {CompressionOptions, StreamMeta, WorkerChunk} from './types.ts';
import {GenericWorker} from './stream/GenericWorker.ts';

const ARRAY_TYPE = 'uint8array';

export const magic = '\x08\x00';

export type FlateAction = 'Deflate' | 'Inflate';

type PakoWorker = Deflate | Inflate;

/**
 * Create a worker that uses pako to inflate/deflate.
 */
class FlateWorker extends GenericWorker {
    private _pako: PakoWorker | null;
    private readonly _pakoAction: FlateAction;
    private readonly _pakoOptions: CompressionOptions;
    // the `meta` object from the last chunk received
    // this allow this worker to pass around metadata
    meta: StreamMeta;

    constructor(action: FlateAction, options: CompressionOptions) {
        super('FlateWorker/' + action);

        this._pako = null;
        this._pakoAction = action;
        this._pakoOptions = options;
        this.meta = {};
    }

    override processChunk(chunk: WorkerChunk): void {
        this.meta = chunk.meta;
        if (this._pako === null) {
            this._createPako();
        }
        (this._pako as PakoWorker).push(utils.transformTo(ARRAY_TYPE, chunk.data) as Uint8Array, false);
    }

    override flush(): void {
        super.flush();
        if (this._pako === null) {
            this._createPako();
        }
        (this._pako as PakoWorker).push(new Uint8Array(0), true);
    }

    override cleanUp(): void {
        super.cleanUp();
        this._pako = null;
    }

    /**
     * Create the _pako object.
     */
    private _createPako(): void {
        const options = {
            chunkSize: 65536,
            raw: true,
            level: this._pakoOptions.level || -1 // default compression
        };
        const pako = this._pakoAction === 'Deflate' ? new Deflate(options) : new Inflate(options);
        this._pako = pako;
        pako.onData = (data: Uint8Array) => {
            this.push({
                data: data,
                meta: this.meta
            });
        };
    }
}

export function compressWorker(compressionOptions: CompressionOptions): GenericWorker {
    return new FlateWorker('Deflate', compressionOptions);
}

export function uncompressWorker(): GenericWorker {
    return new FlateWorker('Inflate', {});
}
