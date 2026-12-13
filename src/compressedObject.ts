import external from './external.ts';
import type {Compression, CompressionOptions, DataType} from './types.ts';
import {Crc32Probe} from './stream/Crc32Probe.ts';
import {DataLengthProbe} from './stream/DataLengthProbe.ts';
import {DataWorker} from './stream/DataWorker.ts';
import {GenericWorker} from './stream/GenericWorker.ts';

/**
 * Represent a compressed object, with everything needed to decompress it.
 */
export class CompressedObject {
    compressedSize: number;
    uncompressedSize: number;
    crc32: number;
    compression: Compression;
    compressedContent: DataType;

    constructor(
        compressedSize: number,
        uncompressedSize: number,
        crc32: number,
        compression: Compression,
        data: DataType
    ) {
        this.compressedSize = compressedSize;
        this.uncompressedSize = uncompressedSize;
        this.crc32 = crc32;
        this.compression = compression;
        this.compressedContent = data;
    }

    /**
     * Create a worker to get the uncompressed content.
     */
    getContentWorker(): GenericWorker {
        const worker = new DataWorker(external.Promise.resolve(this.compressedContent))
            .pipe(this.compression.uncompressWorker())
            .pipe(new DataLengthProbe('data_length'));

        const that = this;
        worker.on('end', () => {
            if (worker.streamInfo.data_length !== that.uncompressedSize) {
                throw new Error('Bug : uncompressed data size mismatch');
            }
        });
        return worker;
    }

    /**
     * Create a worker to get the compressed content.
     */
    getCompressedWorker(): GenericWorker {
        return new DataWorker(external.Promise.resolve(this.compressedContent))
            .withStreamInfo('compressedSize', this.compressedSize)
            .withStreamInfo('uncompressedSize', this.uncompressedSize)
            .withStreamInfo('crc32', this.crc32)
            .withStreamInfo('compression', this.compression);
    }

    /**
     * Chain the given worker with other workers to compress the content with the
     * given compression.
     */
    static createWorkerFrom(
        uncompressedWorker: GenericWorker,
        compression: Compression,
        compressionOptions: CompressionOptions
    ): GenericWorker {
        return uncompressedWorker
            .pipe(new Crc32Probe())
            .pipe(new DataLengthProbe('uncompressedSize'))
            .pipe(compression.compressWorker(compressionOptions))
            .pipe(new DataLengthProbe('compressedSize'))
            .withStreamInfo('compression', compression);
    }
}
