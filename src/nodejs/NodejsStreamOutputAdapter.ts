import {Readable} from 'readable-stream';
import type {DataType, OnUpdateCallback, StreamMeta} from '../types.ts';
import type {StreamHelper} from '../stream/StreamHelper.ts';

export interface NodejsStreamOutputAdapterOptions {
    objectMode?: boolean;
}

/**
 * A nodejs stream using a worker as source.
 * @see the SourceWrapper in http://nodejs.org/api/stream.html
 */
export class NodejsStreamOutputAdapter extends Readable {
    private readonly _helper: StreamHelper;

    constructor(
        helper: StreamHelper,
        options: NodejsStreamOutputAdapterOptions,
        updateCb?: OnUpdateCallback
    ) {
        super(options);
        this._helper = helper;

        helper
            .on('data', (data: DataType, meta: StreamMeta) => {
                if (!this.push(data)) {
                    this._helper.pause();
                }
                if (updateCb) {
                    updateCb({
                        percent: typeof meta.percent === 'number' ? meta.percent : 0,
                        currentFile: typeof meta.currentFile === 'string' ? meta.currentFile : null
                    });
                }
            })
            .on('error', (e?: unknown) => {
                this.emit('error', e);
            })
            .on('end', () => {
                this.push(null);
            });
    }

    override _read(): void {
        this._helper.resume();
    }
}
