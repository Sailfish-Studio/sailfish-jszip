import * as utils from '../utils.ts';
import type {TransformTarget, WorkerChunk} from '../types.ts';
import {GenericWorker} from './GenericWorker.ts';

/**
 * A worker which convert chunks to a specified type.
 */
export class ConvertWorker extends GenericWorker {
    destType: TransformTarget;

    constructor(destType: TransformTarget) {
        super('ConvertWorker to ' + destType);
        this.destType = destType;
    }

    override processChunk(chunk: WorkerChunk): void {
        this.push({
            data: utils.transformTo(this.destType, chunk.data),
            meta: chunk.meta
        });
    }
}
