import crc32 from '../crc32.ts';
import type {WorkerChunk} from '../types.ts';
import {GenericWorker} from './GenericWorker.ts';

/**
 * A worker which calculate the crc32 of the data flowing through.
 */
export class Crc32Probe extends GenericWorker {
    constructor() {
        super('Crc32Probe');
        this.withStreamInfo('crc32', 0);
    }

    override processChunk(chunk: WorkerChunk): void {
        this.streamInfo.crc32 = crc32(chunk.data, (this.streamInfo.crc32 as number) || 0);
        this.push(chunk);
    }
}
