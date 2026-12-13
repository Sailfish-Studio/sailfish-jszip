import type {DataType, FileOptions, OnUpdateCallback} from './types.ts';
import type {Compression, CompressionOptions} from './types.ts';
import {CompressedObject} from './compressedObject.ts';
import {DataWorker} from './stream/DataWorker.ts';
import {GenericWorker} from './stream/GenericWorker.ts';
import {StreamHelper} from './stream/StreamHelper.ts';
import type {NodejsStreamOutputAdapter} from './nodejs/NodejsStreamOutputAdapter.ts';
import {Utf8DecodeWorker, Utf8EncodeWorker} from './utf8.ts';

/**
 * A simple object representing a file in the zip file.
 */
export class ZipObject {
    name: string;
    dir: boolean;
    date: Date;
    comment: string | null;
    unixPermissions: number | string | null;
    dosPermissions: number | null;
    /**
     * Present for files loaded with `loadAsync`. May contain ".." path
     * components; the sanitised name is available as `name`.
     */
    unsafeOriginalName?: string;

    options: {
        compression?: string | null;
        compressionOptions?: CompressionOptions | null;
    };

    private readonly _data: DataType | CompressedObject | GenericWorker;
    private readonly _dataBinary: boolean | undefined;

    constructor(
        name: string,
        data: DataType | CompressedObject | GenericWorker,
        options: Required<Pick<FileOptions, 'dir' | 'date' | 'comment' | 'unixPermissions' | 'dosPermissions' | 'binary'>> &
            Pick<FileOptions, 'compression' | 'compressionOptions'>
    ) {
        this.name = name;
        this.dir = options.dir;
        this.date = options.date as Date;
        this.comment = options.comment ?? null;
        this.unixPermissions = options.unixPermissions ?? null;
        this.dosPermissions = options.dosPermissions ?? null;

        this._data = data;
        this._dataBinary = options.binary;
        // keep only the compression
        this.options = {
            compression: options.compression,
            compressionOptions: options.compressionOptions
        };
    }

    /**
     * Create an internal stream for the content of this object.
     */
    internalStream(type: string): StreamHelper {
        let result: GenericWorker | null = null;
        let outputType = 'string';
        try {
            if (!type) {
                throw new Error('No output type specified.');
            }
            outputType = type.toLowerCase();
            const askUnicodeString = outputType === 'string' || outputType === 'text';
            if (outputType === 'binarystring' || outputType === 'text') {
                outputType = 'string';
            }
            result = this._decompressWorker();

            const isUnicodeString = !this._dataBinary;

            if (isUnicodeString && !askUnicodeString) {
                result = result.pipe(new Utf8EncodeWorker());
            }
            if (!isUnicodeString && askUnicodeString) {
                result = result.pipe(new Utf8DecodeWorker());
            }
        } catch (e) {
            const errorWorker = new GenericWorker('error');
            errorWorker.error(e instanceof Error ? e : new Error(String(e)));
            result = errorWorker;
        }

        return new StreamHelper(result as GenericWorker, outputType, '');
    }

    /**
     * Prepare the content in the asked type.
     */
    async(type: string, onUpdate?: OnUpdateCallback): Promise<DataType | Blob> {
        return this.internalStream(type).accumulate(onUpdate);
    }

    /**
     * Prepare the content as a nodejs stream.
     */
    nodeStream(type?: string, onUpdate?: OnUpdateCallback): NodejsStreamOutputAdapter {
        return this.internalStream(type || 'nodebuffer').toNodejsStream(onUpdate);
    }

    /**
     * Return a worker for the compressed content.
     */
    _compressWorker(compression: Compression, compressionOptions: CompressionOptions): GenericWorker {
        if (
            this._data instanceof CompressedObject &&
            this._data.compression.magic === compression.magic
        ) {
            return this._data.getCompressedWorker();
        } else {
            let result = this._decompressWorker();
            if (!this._dataBinary) {
                result = result.pipe(new Utf8EncodeWorker());
            }
            return CompressedObject.createWorkerFrom(result, compression, compressionOptions);
        }
    }

    /**
     * Return a worker for the decompressed content.
     */
    private _decompressWorker(): GenericWorker {
        if (this._data instanceof CompressedObject) {
            return this._data.getContentWorker();
        } else if (this._data instanceof GenericWorker) {
            return this._data;
        } else {
            return new DataWorker(Promise.resolve(this._data));
        }
    }

    /* Methods removed in JSZip 3.0, kept for API compatibility. */
    asText(): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    asBinary(): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    asNodeBuffer(): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    asUint8Array(): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    asArrayBuffer(): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }
}
