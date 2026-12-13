import {GenericWorker} from '../stream/GenericWorker.ts';

/**
 * A worker that use a nodejs stream as source.
 */
export class NodejsStreamInputAdapter extends GenericWorker {
    private readonly _stream: NodeJS.ReadableStream;
    private _upstreamEnded: boolean;

    constructor(filename: string, stream: NodeJS.ReadableStream) {
        super('Nodejs stream input adapter for ' + filename);
        this._upstreamEnded = false;
        this._stream = stream;
        this._bindStream(stream);
    }

    /**
     * Prepare the stream and bind the callbacks on it.
     * Do this ASAP on node 0.10 ! A lazy binding doesn't always work.
     */
    private _bindStream(stream: NodeJS.ReadableStream): void {
        stream.pause();
        stream
            .on('data', (chunk: import('../types.ts').DataType) => {
                this.push({
                    data: chunk,
                    meta: {
                        percent: 0
                    }
                });
            })
            .on('error', (e: Error) => {
                if (this.isPaused) {
                    this.generatedError = e;
                } else {
                    this.error(e);
                }
            })
            .on('end', () => {
                if (this.isPaused) {
                    this._upstreamEnded = true;
                } else {
                    this.end();
                }
            });
    }

    override pause(): boolean {
        if (!super.pause()) {
            return false;
        }
        this._stream.pause();
        return true;
    }

    override resume(): boolean {
        if (!super.resume()) {
            return false;
        }

        if (this._upstreamEnded) {
            this.end();
        } else {
            this._stream.resume();
        }

        return true;
    }
}
