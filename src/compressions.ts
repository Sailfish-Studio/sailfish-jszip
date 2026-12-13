import type {Compression, CompressionOptions} from './types.ts';
import {GenericWorker} from './stream/GenericWorker.ts';
import * as flate from './flate.ts';

export const STORE: Compression = {
    magic: '\x00\x00',
    compressWorker(): GenericWorker {
        return new GenericWorker('STORE compression');
    },
    uncompressWorker(): GenericWorker {
        return new GenericWorker('STORE decompression');
    }
};

export const DEFLATE: Compression = {
    magic: flate.magic,
    compressWorker(compressionOptions: CompressionOptions): GenericWorker {
        return flate.compressWorker(compressionOptions);
    },
    uncompressWorker(): GenericWorker {
        return flate.uncompressWorker();
    }
};

export type CompressionName = 'STORE' | 'DEFLATE';

const compressions: Record<string, Compression> = {
    STORE,
    DEFLATE
};

export default compressions;
