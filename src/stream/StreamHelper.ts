import * as base64 from '../base64.ts';
import external from '../external.ts';
import support from '../support.ts';
import * as utils from '../utils.ts';
import type {DataType, InputType, OnUpdateCallback, StreamMeta, TransformTarget, WorkerChunk} from '../types.ts';
import {ConvertWorker} from './ConvertWorker.ts';
import {GenericWorker} from './GenericWorker.ts';
import {NodejsStreamOutputAdapter} from '../nodejs/NodejsStreamOutputAdapter.ts';

/**
 * Apply the final transformation of the data.
 */
function transformZipOutput(type: string, content: DataType, mimeType: string): DataType | Blob {
    switch (type) {
        case 'blob':
            return utils.newBlob(utils.transformTo('arraybuffer', content) as unknown as ArrayBuffer, mimeType);
        case 'base64':
            return base64.encode(content);
        default:
            return utils.transformTo(type, content) as DataType;
    }
}

/**
 * Concatenate an array of data of the given type.
 */
function concat(type: string, dataArray: DataType[]): DataType {
    let index = 0;
    let res: Uint8Array | null = null;
    let totalLength = 0;
    for (let i = 0; i < dataArray.length; i++) {
        totalLength += dataArray[i]!.length;
    }
    switch (type) {
        case 'string':
            return (dataArray as string[]).join('');
        case 'array':
            return (dataArray as number[][]).flat();
        case 'uint8array':
            res = new Uint8Array(totalLength);
            for (let i = 0; i < dataArray.length; i++) {
                const chunk = dataArray[i] as Uint8Array;
                res.set(chunk, index);
                index += chunk.length;
            }
            return res;
        case 'nodebuffer':
            return Buffer.concat(dataArray as Buffer[]) as unknown as DataType;
        default:
            throw new Error("concat : unsupported type '" + type + "'");
    }
}

export type AccumulatedResult = DataType | Blob;

/**
 * Listen a StreamHelper, accumulate its content and concatenate it into a
 * complete block.
 */
function accumulate(helper: StreamHelper, updateCallback?: OnUpdateCallback): Promise<AccumulatedResult> {
    return new external.Promise<AccumulatedResult>((resolve, reject) => {
        let dataArray: DataType[] = [];
        const chunkType = helper._internalType;
        const resultType = helper._outputType;
        const mimeType = helper._mimeType;
        helper
            .on('data', (data: DataType, meta: StreamMeta) => {
                dataArray.push(data);
                if (updateCallback) {
                    updateCallback({
                        percent: typeof meta.percent === 'number' ? meta.percent : 0,
                        currentFile: typeof meta.currentFile === 'string' ? meta.currentFile : null
                    });
                }
            })
            .on('error', (err?: unknown) => {
                dataArray = [];
                reject(err instanceof Error ? err : new Error(String(err)));
            })
            .on('end', () => {
                try {
                    const result = transformZipOutput(resultType, concat(chunkType, dataArray), mimeType);
                    resolve(result);
                } catch (e) {
                    reject(e instanceof Error ? e : new Error(String(e)));
                }
                dataArray = [];
            })
            .resume();
    });
}

/**
 * An helper to easily use workers outside of JSZip.
 */
export class StreamHelper {
    /** the type used internally */
    readonly _internalType: InputType;
    /** the type used to output results */
    readonly _outputType: string;
    /** the mime type */
    readonly _mimeType: string;
    readonly _worker: GenericWorker;

    constructor(worker: GenericWorker, outputType: string, mimeType: string) {
        let internalType = outputType as InputType;
        switch (outputType) {
            case 'blob':
            case 'arraybuffer':
                internalType = 'uint8array';
                break;
            case 'base64':
                internalType = 'string';
                break;
        }

        this._internalType = internalType;
        this._outputType = outputType;
        this._mimeType = mimeType;

        try {
            utils.checkSupport(internalType);
            // `internalType` is derived from `outputType`; the 'arraybuffer'
            // output is rewritten to 'uint8array' above, so chunks are only
            // ever converted to a `DataType`-compatible target here.
            this._worker = worker.pipe(new ConvertWorker(internalType as TransformTarget));
            // the last workers can be rewired without issues but we need to
            // prevent any updates on previous workers.
            worker.lock();
        } catch (e) {
            this._worker = new GenericWorker('error');
            this._worker.error(e instanceof Error ? e : new Error(String(e)));
        }
    }

    /**
     * Listen a StreamHelper, accumulate its content and concatenate it into a
     * complete block.
     */
    accumulate(updateCb?: OnUpdateCallback): Promise<AccumulatedResult> {
        return accumulate(this, updateCb);
    }

    /**
     * Add a listener on an event triggered on a stream.
     */
    on(evt: 'data', fn: (data: DataType, meta: StreamMeta) => void): this;
    on(evt: 'end' | 'error', fn: (arg?: unknown) => void): this;
    on(evt: string, fn: (...args: never[]) => void): this {
        const self = this;

        if (evt === 'data') {
            this._worker.on(evt, (chunk: WorkerChunk) => {
                (fn as (data: DataType, meta: StreamMeta) => void).call(self, chunk.data, chunk.meta);
            });
        } else if (evt === 'end') {
            this._worker.on('end', (arg?: unknown) => {
                utils.delay(fn as (...args: unknown[]) => void, [arg], self);
            });
        } else {
            this._worker.on('error', (arg?: unknown) => {
                utils.delay(fn as (...args: unknown[]) => void, [arg], self);
            });
        }
        return this;
    }

    /**
     * Resume the flow of chunks.
     */
    resume(): this {
        utils.delay(this._worker.resume, [], this._worker);
        return this;
    }

    /**
     * Pause the flow of chunks.
     */
    pause(): this {
        this._worker.pause();
        return this;
    }

    /**
     * Return a nodejs stream for this helper.
     */
    toNodejsStream(updateCb?: OnUpdateCallback): NodejsStreamOutputAdapter {
        utils.checkSupport('nodestream');
        if (this._outputType !== 'nodebuffer') {
            // an object stream containing blob/arraybuffer/uint8array/string
            // is strange and I don't know if it would be useful.
            throw new Error(this._outputType + ' is not supported by this method');
        }

        return new NodejsStreamOutputAdapter(
            this,
            {
                objectMode: this._outputType !== 'nodebuffer'
            },
            updateCb
        );
    }
}
