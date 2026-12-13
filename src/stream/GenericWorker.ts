import type {StreamInfo, WorkerChunk} from '../types.ts';

export type WorkerEvent = 'data' | 'end' | 'error';

export type DataListener = (chunk: WorkerChunk) => void;
export type EndListener = (arg?: unknown) => void;
export type ErrorListener = (error: Error) => void;

/**
 * A worker that does nothing but passing chunks to the next one. This is like
 * a nodejs stream but with some differences. On the good side :
 * - it works on IE 6-9 without any issue / polyfill
 * - it weights less than the full dependencies bundled with browserify
 * - it forwards errors (no need to declare an error handler EVERYWHERE)
 *
 * A chunk is an object with 2 attributes : `meta` and `data`. The former is an
 * object containing anything (`percent` for example), see each worker for more
 * details. The latter is the real data (String, Uint8Array, etc).
 */
export class GenericWorker {
    // the name of the stream (mainly used for debugging purposes)
    name: string;
    // an object containing metadata about the workers chain
    streamInfo: StreamInfo;
    // an error which happened when the worker was paused
    generatedError: Error | null;
    // an object containing metadata to be merged by this worker into the general metadata
    extraStreamInfo: StreamInfo;
    // true if the stream is paused (and should not do anything), false otherwise
    isPaused: boolean;
    // true if the stream is finished (and should not do anything), false otherwise
    isFinished: boolean;
    // true if the stream is locked to prevent further structure updates (pipe), false otherwise
    isLocked: boolean;
    // the event listeners
    private _listeners: {
        data: DataListener[];
        end: EndListener[];
        error: ErrorListener[];
    };
    // the previous worker, if any
    previous: GenericWorker | null;

    constructor(name?: string) {
        this.name = name || 'default';
        this.streamInfo = {};
        this.generatedError = null;
        this.extraStreamInfo = {};
        this.isPaused = true;
        this.isFinished = false;
        this.isLocked = false;
        this._listeners = {
            data: [],
            end: [],
            error: []
        };
        this.previous = null;
    }

    /**
     * Push a chunk to the next workers.
     */
    push(chunk: WorkerChunk): void {
        this.emit('data', chunk);
    }

    /**
     * End the stream.
     * @return true if this call ended the worker, false otherwise.
     */
    end(): boolean {
        if (this.isFinished) {
            return false;
        }

        this.flush();
        try {
            this.emit('end');
            this.cleanUp();
            this.isFinished = true;
        } catch (e) {
            this.emit('error', e instanceof Error ? e : new Error(String(e)));
        }
        return true;
    }

    /**
     * End the stream with an error.
     * @return true if this call ended the worker with an error, false otherwise.
     */
    error(e: Error): boolean {
        if (this.isFinished) {
            return false;
        }

        if (this.isPaused) {
            this.generatedError = e;
        } else {
            this.isFinished = true;

            this.emit('error', e);

            // in the workers chain exploded in the middle of the chain,
            // the error event will go downward but we also need to notify
            // workers upward that there has been an error.
            if (this.previous) {
                this.previous.error(e);
            }

            this.cleanUp();
        }
        return true;
    }

    /**
     * Add a callback on an event.
     */
    on(name: 'data', listener: DataListener): this;
    on(name: 'end', listener: EndListener): this;
    on(name: 'error', listener: ErrorListener): this;
    on(name: WorkerEvent, listener: DataListener | EndListener | ErrorListener): this {
        if (name === 'data') {
            this._listeners.data.push(listener as DataListener);
        } else if (name === 'end') {
            this._listeners.end.push(listener as EndListener);
        } else {
            this._listeners.error.push(listener as ErrorListener);
        }
        return this;
    }

    /**
     * Clean any references when a worker is ending.
     */
    cleanUp(): void {
        this.streamInfo = {};
        this.generatedError = null;
        this.extraStreamInfo = {};
        this._listeners = {
            data: [],
            end: [],
            error: []
        };
    }

    /**
     * Trigger an event. This will call registered callback with the provided arg.
     */
    emit(name: 'data', arg: WorkerChunk): void;
    emit(name: 'end' | 'error', arg?: unknown): void;
    emit(name: WorkerEvent, arg?: unknown): void {
        if (name === 'data') {
            for (const listener of this._listeners.data) {
                listener(arg as WorkerChunk);
            }
        } else if (name === 'end') {
            for (const listener of this._listeners.end) {
                listener(arg);
            }
        } else {
            for (const listener of this._listeners.error) {
                listener(arg instanceof Error ? arg : new Error(String(arg)));
            }
        }
    }

    /**
     * Chain a worker with an other.
     * @param next the worker receiving events from the current one.
     * @return the next worker for chainability
     */
    pipe(next: GenericWorker): GenericWorker {
        return next.registerPrevious(this);
    }

    /**
     * Same as `pipe` in the other direction.
     * Implementing the API with the point of view of the next one registering
     * a source is easier, see the ZipFileWorker.
     */
    registerPrevious(previous: GenericWorker): this {
        if (this.isLocked) {
            throw new Error("The stream '" + this + "' has already been used.");
        }

        // sharing the streamInfo...
        this.streamInfo = previous.streamInfo;
        // ... and adding our own bits
        this.mergeStreamInfo();
        this.previous = previous;
        previous.on('data', chunk => {
            this.processChunk(chunk);
        });
        previous.on('end', () => {
            this.end();
        });
        previous.on('error', e => {
            this.error(e);
        });
        return this;
    }

    /**
     * Pause the stream so it doesn't send events anymore.
     * @return true if this call paused the worker, false otherwise.
     */
    pause(): boolean {
        if (this.isPaused || this.isFinished) {
            return false;
        }
        this.isPaused = true;

        if (this.previous) {
            this.previous.pause();
        }
        return true;
    }

    /**
     * Resume a paused stream.
     * @return true if this call resumed the worker, false otherwise.
     */
    resume(): boolean {
        if (!this.isPaused || this.isFinished) {
            return false;
        }
        this.isPaused = false;

        // if true, the worker tried to resume but failed
        let withError = false;
        if (this.generatedError) {
            this.error(this.generatedError);
            withError = true;
        }
        if (this.previous) {
            this.previous.resume();
        }

        return !withError;
    }

    /**
     * Flush any remaining bytes as the stream is ending.
     */
    flush(): void {}

    /**
     * Process a chunk. This is usually the method overridden.
     */
    processChunk(chunk: WorkerChunk): void {
        this.push(chunk);
    }

    /**
     * Add a key/value to be added in the workers chain streamInfo once activated.
     */
    withStreamInfo(key: string, value: unknown): this {
        this.extraStreamInfo[key] = value;
        this.mergeStreamInfo();
        return this;
    }

    /**
     * Merge this worker's streamInfo into the chain's streamInfo.
     */
    mergeStreamInfo(): void {
        for (const key in this.extraStreamInfo) {
            if (!Object.prototype.hasOwnProperty.call(this.extraStreamInfo, key)) {
                continue;
            }
            this.streamInfo[key] = this.extraStreamInfo[key];
        }
    }

    /**
     * Lock the stream to prevent further updates on the workers chain.
     * After calling this method, all calls to pipe will fail.
     */
    lock(): void {
        if (this.isLocked) {
            throw new Error("The stream '" + this + "' has already been used.");
        }
        this.isLocked = true;
        if (this.previous) {
            this.previous.lock();
        }
    }

    /**
     * Pretty print the workers chain.
     */
    toString(): string {
        const me = 'Worker ' + this.name;
        if (this.previous) {
            return this.previous + ' -> ' + me;
        } else {
            return me;
        }
    }
}
