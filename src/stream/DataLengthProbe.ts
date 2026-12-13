import type {WorkerChunk} from '../types.ts';
import {GenericWorker} from './GenericWorker.ts';

/**
 * A worker which calculate the total length of the data flowing through.
 */
export class DataLengthProbe extends GenericWorker {
    propName: string;

    constructor(propName: string) {
        super('DataLengthProbe for ' + propName);
        this.propName = propName;
        this.withStreamInfo(propName, 0);
    }

    override processChunk(chunk: WorkerChunk): void {
        if (chunk) {
            const length = (this.streamInfo[this.propName] as number) || 0;
            this.streamInfo[this.propName] = length + chunk.data.length;
        }
        super.processChunk(chunk);
    }
}
