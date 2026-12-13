import external from './external.ts';
import * as nodejsUtils from './nodejsUtils.ts';
import {Crc32Probe} from './stream/Crc32Probe.ts';
import type {DataType, FileOptions, InputData, LoadOptions, ResolvedLoadOptions} from './types.ts';
import * as utils from './utils.ts';
import * as utf8 from './utf8.ts';
import {ZipEntries} from './zipEntries.ts';
import type {JSZip} from './jszip.ts';

/**
 * Check the CRC32 of an entry.
 */
function checkEntryCRC32(zipEntry: import('./zipEntry.ts').ZipEntry): Promise<void> {
    return new external.Promise<void>((resolve, reject) => {
        const worker = zipEntry.decompressed.getContentWorker().pipe(new Crc32Probe());
        worker
            .on('error', (e: Error) => {
                reject(e);
            })
            .on('end', () => {
                if (worker.streamInfo.crc32 !== zipEntry.decompressed.crc32) {
                    reject(new Error('Corrupted zip : CRC32 mismatch'));
                } else {
                    resolve();
                }
            })
            .resume();
    });
}

/**
 * Load a zip file.
 */
export default function load(
    this: JSZip,
    data: InputData,
    options?: LoadOptions
): Promise<JSZip> {
    const zip = this;
    const opts = utils.extend<ResolvedLoadOptions>(options ?? {}, {
        base64: false,
        checkCRC32: false,
        optimizedBinaryString: false,
        createFolders: false,
        decodeFileName: utf8.utf8decode as (bytes: DataType) => string
    });

    if (nodejsUtils.isNode && nodejsUtils.isStream(data)) {
        return external.Promise.reject(
            new Error("JSZip can't accept a stream when loading a zip file.")
        );
    }

    return utils
        .prepareContent('the loaded zip file', data, true, opts.optimizedBinaryString, opts.base64)
        .then((content: DataType) => {
            const zipEntries = new ZipEntries(opts);
            zipEntries.load(content);
            return zipEntries;
        })
        .then((zipEntries: ZipEntries) => {
            const promises: Array<Promise<ZipEntries> | Promise<void>> = [external.Promise.resolve(zipEntries)];
            const files = zipEntries.files;
            if (opts.checkCRC32) {
                for (let i = 0; i < files.length; i++) {
                    promises.push(checkEntryCRC32(files[i] as import('./zipEntry.ts').ZipEntry));
                }
            }
            return external.Promise.all(promises);
        })
        .then((results: Array<ZipEntries | void>) => {
            const zipEntries = results.shift() as ZipEntries;
            const files = zipEntries.files;
            for (let i = 0; i < files.length; i++) {
                const input = files[i] as import('./zipEntry.ts').ZipEntry;

                const unsafeName = input.fileNameStr;
                const safeName = utils.resolve(input.fileNameStr);

                zip.file(safeName, input.decompressed, {
                    binary: true,
                    optimizedBinaryString: true,
                    date: input.date,
                    dir: input.dir,
                    comment: input.fileCommentStr.length ? input.fileCommentStr : null,
                    unixPermissions: input.unixPermissions,
                    dosPermissions: input.dosPermissions,
                    createFolders: opts.createFolders
                });
                if (!input.dir) {
                    const zipObject = zip.file(safeName);
                    if (zipObject) {
                        zipObject.unsafeOriginalName = unsafeName;
                    }
                }
            }
            if (zipEntries.zipComment.length) {
                zip.comment = zipEntries.zipComment;
            }

            return zip;
        });
}
