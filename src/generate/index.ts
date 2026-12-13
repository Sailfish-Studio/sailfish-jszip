import compressions from '../compressions.ts';
import type {Compression, CompressionOptions, ZipSource} from '../types.ts';
import {ZipFileWorker} from './ZipFileWorker.ts';
import type {EncodeFileName} from '../types.ts';

/**
 * Find the compression to use.
 */
function getCompression(
    fileCompression: string | null | undefined,
    zipCompression: string
): Compression {
    const compressionName = fileCompression || zipCompression;
    const compression = compressions[compressionName];
    if (!compression) {
        throw new Error(compressionName + ' is not a valid compression method !');
    }
    return compression;
}

export interface GenerateWorkerOptions {
    streamFiles: boolean;
    compression: string;
    compressionOptions: CompressionOptions | null;
    platform: string;
    encodeFileName: EncodeFileName;
}

/**
 * Create a worker to generate a zip file.
 */
export function generateWorker(
    zip: ZipSource,
    options: GenerateWorkerOptions,
    comment: string
): ZipFileWorker {
    const zipFileWorker = new ZipFileWorker(
        options.streamFiles,
        comment,
        options.platform,
        options.encodeFileName
    );
    let entriesCount = 0;
    try {
        zip.forEach((relativePath, file) => {
            entriesCount++;
            const compression = getCompression(file.options.compression, options.compression);
            const compressionOptions = file.options.compressionOptions || options.compressionOptions || {};
            const dir = file.dir,
                date = file.date;

            file._compressWorker(compression, compressionOptions)
                .withStreamInfo('file', {
                    name: relativePath,
                    dir: dir,
                    date: date,
                    comment: file.comment || '',
                    unixPermissions: file.unixPermissions,
                    dosPermissions: file.dosPermissions
                })
                .pipe(zipFileWorker);
        });
        zipFileWorker.entriesCount = entriesCount;
    } catch (e) {
        zipFileWorker.error(e instanceof Error ? e : new Error(String(e)));
    }

    return zipFileWorker;
}
