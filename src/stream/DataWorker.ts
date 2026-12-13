import * as utils from '../utils.ts';
import type {DataType, InputType, WorkerChunk} from '../types.ts';
import {GenericWorker} from './GenericWorker.ts';

// the size of the generated chunks
const DEFAULT_BLOCK_SIZE = 64 * 1024;

/**
 * A worker that reads a content and emits chunks.
 */
export class DataWorker extends GenericWorker {
    dataIsReady: boolean;
    index: number;
    max: number;
    data: DataType | null;
    type: InputType | undefined;
    private _tickScheduled: boolean;

    constructor(dataP: Promise<DataType>) {
        super('DataWorker');
        this.dataIsReady = false;
        this.index = 0;
        this.max = 0;
        this.data = null;
        this.type = undefined;
        this._tickScheduled = false;

        dataP.then(
            data => {
                this.dataIsReady = true;
                this.data = data;
                this.max = (data && data.length) || 0;
                this.type = utils.getTypeOf(data);
                if (!this.isPaused) {
                    this._tickAndRepeat();
                }
            },
            e => {
                this.error(e instanceof Error ? e : new Error(String(e)));
            }
        );
    }

    override cleanUp(): void {
        super.cleanUp();
        this.data = null;
    }

    override resume(): boolean {
        if (!super.resume()) {
            return false;
        }

        if (!this._tickScheduled && this.dataIsReady) {
            this._tickScheduled = true;
            utils.delay(this._tickAndRepeat, [], this);
        }
        return true;
    }

    /**
     * Trigger a tick a schedule an other call to this function.
     */
    private _tickAndRepeat(): void {
        this._tickScheduled = false;
        if (this.isPaused || this.isFinished) {
            return;
        }
        this._tick();
        if (!this.isFinished) {
            utils.delay(this._tickAndRepeat, [], this);
            this._tickScheduled = true;
        }
    }

    /**
     * Read and push a chunk.
     */
    private _tick(): boolean | void {
        if (this.isPaused || this.isFinished) {
            return false;
        }

        const size = DEFAULT_BLOCK_SIZE;
        let data: DataType | null = null;
        const nextIndex = Math.min(this.max, this.index + size);
        if (this.index >= this.max) {
            // EOF
            return this.end();
        } else {
            switch (this.type) {
                case 'string':
                    data = (this.data as string).substring(this.index, nextIndex);
                    break;
                case 'uint8array':
                case 'nodebuffer':
                    data = (this.data as Uint8Array).subarray(this.index, nextIndex);
                    break;
                case 'array':
                    data = (this.data as number[]).slice(this.index, nextIndex);
                    break;
            }
            this.index = nextIndex;
            const chunk: WorkerChunk = {
                data: data ?? '',
                meta: {
                    percent: this.max ? (this.index / this.max) * 100 : 0
                }
            };
            this.push(chunk);
        }
    }
}
