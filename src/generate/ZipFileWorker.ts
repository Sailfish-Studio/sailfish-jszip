import crc32 from '../crc32.ts';
import * as signature from '../signature.ts';
import type {
    Compression,
    DataType,
    EncodeFileName,
    FileInfo,
    StreamInfo,
    WorkerChunk
} from '../types.ts';
import {GenericWorker} from '../stream/GenericWorker.ts';
import * as utf8 from '../utf8.ts';
import * as utils from '../utils.ts';

/**
 * Transform an integer into a string in hexadecimal.
 */
function decToHex(dec: number, bytes: number): string {
    let hex = '';
    for (let i = 0; i < bytes; i++) {
        hex += String.fromCharCode(dec & 0xff);
        dec = dec >>> 8;
    }
    return hex;
}

function getFile(streamInfo: StreamInfo): FileInfo {
    return streamInfo.file as FileInfo;
}

function getNumber(streamInfo: StreamInfo, key: string): number {
    return (streamInfo[key] as number) ?? 0;
}

/**
 * Generate the UNIX part of the external file attributes.
 *
 * adapted from http://unix.stackexchange.com/questions/14705/the-zip-formats-external-file-attribute :
 *
 * TTTTsstrwxrwxrwx0000000000ADVSHR
 * ^^^^____________________________ file type, see zipinfo.c (UNX_*)
 *     ^^^_________________________ setuid, setgid, sticky
 *        ^^^^^^^^^________________ permissions
 *                 ^^^^^^^^^^______ not used ?
 *                           ^^^^^^ DOS attribute bits : Archive, Directory, Volume label, System file, Hidden, Read only
 */
function generateUnixExternalFileAttr(
    unixPermissions: number | string | null,
    isDir: boolean
): number {
    let result: number;
    if (!unixPermissions) {
        // I can't use octal values in strict mode, hence the hexa.
        //  040775 => 0x41fd
        // 0100664 => 0x81b4
        result = isDir ? 0x41fd : 0x81b4;
    } else if (typeof unixPermissions === 'string') {
        result = parseInt(unixPermissions, 8);
    } else {
        result = unixPermissions;
    }
    return (result & 0xffff) << 16;
}

/**
 * Generate the DOS part of the external file attributes.
 */
function generateDosExternalFileAttr(dosPermissions: number | null): number {
    // the dir flag is already set for compatibility
    return (dosPermissions || 0) & 0x3f;
}

/**
 * Generate the various parts used in the construction of the final zip file.
 */
function generateZipParts(
    streamInfo: StreamInfo,
    streamedContent: boolean,
    streamingEnded: boolean,
    offset: number,
    platform: string,
    encodeFileName: EncodeFileName
): {fileRecord: string; dirRecord: string} {
    const file = getFile(streamInfo),
        compression = streamInfo.compression as Compression,
        useCustomEncoding = encodeFileName !== utf8.utf8encode,
        encodedFileName = utils.transformTo('string', encodeFileName(file.name)) as string,
        utfEncodedFileName = utils.transformTo('string', utf8.utf8encode(file.name)) as string,
        comment = file.comment,
        encodedComment = utils.transformTo('string', encodeFileName(comment)) as string,
        utfEncodedComment = utils.transformTo('string', utf8.utf8encode(comment)) as string,
        useUTF8ForFileName = utfEncodedFileName.length !== file.name.length,
        useUTF8ForComment = utfEncodedComment.length !== comment.length,
        dir = file.dir,
        date = file.date;
    let dosTime: number, dosDate: number;
    let extraFields = '';
    let unicodePathExtraField = '';
    let unicodeCommentExtraField = '';

    const dataInfo = {
        crc32: 0,
        compressedSize: 0,
        uncompressedSize: 0
    };

    // if the content is streamed, the sizes/crc32 are only available AFTER
    // the end of the stream.
    if (!streamedContent || streamingEnded) {
        dataInfo.crc32 = getNumber(streamInfo, 'crc32');
        dataInfo.compressedSize = getNumber(streamInfo, 'compressedSize');
        dataInfo.uncompressedSize = getNumber(streamInfo, 'uncompressedSize');
    }

    let bitflag = 0;
    if (streamedContent) {
        // Bit 3: the sizes/crc32 are set to zero in the local header.
        // The correct values are put in the data descriptor immediately
        // following the compressed data.
        bitflag |= 0x0008;
    }
    if (!useCustomEncoding && (useUTF8ForFileName || useUTF8ForComment)) {
        // Bit 11: Language encoding flag (EFS).
        bitflag |= 0x0800;
    }

    let extFileAttr = 0;
    let versionMadeBy = 0;
    if (dir) {
        // dos or unix, we set the dos dir flag
        extFileAttr |= 0x00010;
    }
    if (platform === 'UNIX') {
        versionMadeBy = 0x031e; // UNIX, version 3.0
        extFileAttr |= generateUnixExternalFileAttr(file.unixPermissions, dir);
    } else {
        // DOS or other, fallback to DOS
        versionMadeBy = 0x0014; // DOS, version 2.0
        extFileAttr |= generateDosExternalFileAttr(file.dosPermissions);
    }

    // date
    // @see http://www.delorie.com/djgpp/doc/rbinter/it/52/13.html
    // @see http://www.delorie.com/djgpp/doc/rbinter/it/65/16.html
    // @see http://www.delorie.com/djgpp/doc/rbinter/it/66/16.html

    dosTime = date.getUTCHours();
    dosTime = dosTime << 6;
    dosTime = dosTime | date.getUTCMinutes();
    dosTime = dosTime << 5;
    dosTime = dosTime | (date.getUTCSeconds() / 2);

    dosDate = date.getUTCFullYear() - 1980;
    dosDate = dosDate << 4;
    dosDate = dosDate | (date.getUTCMonth() + 1);
    dosDate = dosDate << 5;
    dosDate = dosDate | date.getUTCDate();

    if (useUTF8ForFileName) {
        // set the unicode path extra field. unzip needs at least one extra
        // field to correctly handle unicode path, so using the path is as good
        // as any other information. This could improve the situation with
        // other archive managers too.
        // This field is usually used without the utf8 flag, with a non
        // unicode path in the header (winrar, winzip).
        unicodePathExtraField =
            // Version
            decToHex(1, 1) +
            // NameCRC32
            decToHex(crc32(encodedFileName), 4) +
            // UnicodeName
            utfEncodedFileName;

        extraFields +=
            // Info-ZIP Unicode Path Extra Field
            '\x75\x70' +
            // size
            decToHex(unicodePathExtraField.length, 2) +
            // content
            unicodePathExtraField;
    }

    if (useUTF8ForComment) {
        unicodeCommentExtraField =
            // Version
            decToHex(1, 1) +
            // CommentCRC32
            decToHex(crc32(encodedComment), 4) +
            // UnicodeName
            utfEncodedComment;

        extraFields +=
            // Info-ZIP Unicode Path Extra Field
            '\x75\x63' +
            // size
            decToHex(unicodeCommentExtraField.length, 2) +
            // content
            unicodeCommentExtraField;
    }

    let header = '';

    // version needed to extract
    header += '\x0A\x00';
    // general purpose bit flag
    header += decToHex(bitflag, 2);
    // compression method
    header += compression.magic;
    // last mod file time
    header += decToHex(dosTime, 2);
    // last mod file date
    header += decToHex(dosDate, 2);
    // crc-32
    header += decToHex(dataInfo.crc32, 4);
    // compressed size
    header += decToHex(dataInfo.compressedSize, 4);
    // uncompressed size
    header += decToHex(dataInfo.uncompressedSize, 4);
    // file name length
    header += decToHex(encodedFileName.length, 2);
    // extra field length
    header += decToHex(extraFields.length, 2);

    const fileRecord = signature.LOCAL_FILE_HEADER + header + encodedFileName + extraFields;

    const dirRecord =
        signature.CENTRAL_FILE_HEADER +
        // version made by (00: DOS)
        decToHex(versionMadeBy, 2) +
        // file header (common to file and central directory)
        header +
        // file comment length
        decToHex(encodedComment.length, 2) +
        // disk number start
        '\x00\x00' +
        // internal file attributes TODO
        '\x00\x00' +
        // external file attributes
        decToHex(extFileAttr, 4) +
        // relative offset of local header
        decToHex(offset, 4) +
        // file name
        encodedFileName +
        // extra field
        extraFields +
        // file comment
        encodedComment;

    return {
        fileRecord: fileRecord,
        dirRecord: dirRecord
    };
}

/**
 * Generate the EOCD record.
 */
function generateCentralDirectoryEnd(
    entriesCount: number,
    centralDirLength: number,
    localDirLength: number,
    comment: string,
    encodeFileName: EncodeFileName
): string {
    const encodedComment = utils.transformTo('string', encodeFileName(comment)) as string;

    // end of central dir signature
    return (
        signature.CENTRAL_DIRECTORY_END +
        // number of this disk
        '\x00\x00' +
        // number of the disk with the start of the central directory
        '\x00\x00' +
        // total number of entries in the central directory on this disk
        decToHex(entriesCount, 2) +
        // total number of entries in the central directory
        decToHex(entriesCount, 2) +
        // size of the central directory   4 bytes
        decToHex(centralDirLength, 4) +
        // offset of start of central directory with respect to the starting disk number
        decToHex(localDirLength, 4) +
        // .ZIP file comment length
        decToHex(encodedComment.length, 2) +
        // .ZIP file comment
        encodedComment
    );
}

/**
 * Generate data descriptors for a file entry.
 */
function generateDataDescriptors(streamInfo: StreamInfo): string {
    return (
        signature.DATA_DESCRIPTOR +
        // crc-32                          4 bytes
        decToHex(getNumber(streamInfo, 'crc32'), 4) +
        // compressed size                 4 bytes
        decToHex(getNumber(streamInfo, 'compressedSize'), 4) +
        // uncompressed size               4 bytes
        decToHex(getNumber(streamInfo, 'uncompressedSize'), 4)
    );
}

/**
 * A worker to concatenate other workers to create a zip file.
 */
export class ZipFileWorker extends GenericWorker {
    // The number of bytes written so far. This doesn't count accumulated chunks.
    bytesWritten: number;
    // The comment of the zip file
    zipComment: string;
    // The platform "generating" the zip file.
    zipPlatform: string;
    // the function to encode file names and comments.
    encodeFileName: EncodeFileName;
    // Should we stream the content of the files ?
    streamFiles: boolean;
    // If `streamFiles` is false, we will need to accumulate the content of the
    // files to calculate sizes / crc32 (and write them *before* the content).
    // This boolean indicates if we are accumulating chunks (it will change a lot
    // during the lifetime of this worker).
    accumulate: boolean;
    // The buffer receiving chunks when accumulating content.
    contentBuffer: WorkerChunk[];
    // The list of generated directory records.
    dirRecords: string[];
    // The offset (in bytes) from the beginning of the zip file for the current source.
    currentSourceOffset: number;
    // The total number of entries in this zip file.
    entriesCount: number;
    // the name of the file currently being added, null when handling the end of the zip file.
    // Used for the emitted metadata.
    currentFile: string | null;

    private readonly _sources: GenericWorker[];

    constructor(streamFiles: boolean, comment: string, platform: string, encodeFileName: EncodeFileName) {
        super('ZipFileWorker');
        // The number of bytes written so far. This doesn't count accumulated chunks.
        this.bytesWritten = 0;
        // The comment of the zip file
        this.zipComment = comment;
        // The platform "generating" the zip file.
        this.zipPlatform = platform;
        // the function to encode file names and comments.
        this.encodeFileName = encodeFileName;
        // Should we stream the content of the files ?
        this.streamFiles = streamFiles;
        this.accumulate = false;
        // The buffer receiving chunks when accumulating content.
        this.contentBuffer = [];
        // The list of generated directory records.
        this.dirRecords = [];
        // The offset (in bytes) from the beginning of the zip file for the current source.
        this.currentSourceOffset = 0;
        // The total number of entries in this zip file.
        this.entriesCount = 0;
        // the name of the file currently being added, null when handling the end of the zip file.
        // Used for the emitted metadata.
        this.currentFile = null;

        this._sources = [];
    }

    override push(chunk: WorkerChunk): void {
        const currentFilePercent = chunk.meta.percent || 0;
        const entriesCount = this.entriesCount;
        const remainingFiles = this._sources.length;

        if (this.accumulate) {
            this.contentBuffer.push(chunk);
        } else {
            this.bytesWritten += chunk.data.length;

            super.push({
                data: chunk.data,
                meta: {
                    currentFile: this.currentFile,
                    percent: entriesCount
                        ? (currentFilePercent + 100 * (entriesCount - remainingFiles - 1)) / entriesCount
                        : 100
                }
            });
        }
    }

    /**
     * The worker started a new source (an other worker).
     */
    openedSource(streamInfo: StreamInfo): void {
        this.currentSourceOffset = this.bytesWritten;
        this.currentFile = getFile(streamInfo).name;

        const streamedContent = this.streamFiles && !getFile(streamInfo).dir;

        // don't stream folders (because they don't have any content)
        if (streamedContent) {
            const record = generateZipParts(
                streamInfo,
                streamedContent,
                false,
                this.currentSourceOffset,
                this.zipPlatform,
                this.encodeFileName
            );
            this.push({
                data: record.fileRecord,
                meta: {percent: 0}
            });
        } else {
            // we need to wait for the whole file before pushing anything
            this.accumulate = true;
        }
    }

    /**
     * The worker finished a source (an other worker).
     */
    closedSource(streamInfo: StreamInfo): void {
        this.accumulate = false;
        const streamedContent = this.streamFiles && !getFile(streamInfo).dir;
        const record = generateZipParts(
            streamInfo,
            streamedContent,
            true,
            this.currentSourceOffset,
            this.zipPlatform,
            this.encodeFileName
        );

        this.dirRecords.push(record.dirRecord);
        if (streamedContent) {
            // after the streamed file, we put data descriptors
            this.push({
                data: generateDataDescriptors(streamInfo),
                meta: {percent: 100}
            });
        } else {
            // the content wasn't streamed, we need to push everything now
            // first the file record, then the content
            this.push({
                data: record.fileRecord,
                meta: {percent: 0}
            });
            while (this.contentBuffer.length) {
                this.push(this.contentBuffer.shift() as WorkerChunk);
            }
        }
        this.currentFile = null;
    }

    override flush(): void {
        const localDirLength = this.bytesWritten;
        for (let i = 0; i < this.dirRecords.length; i++) {
            this.push({
                data: this.dirRecords[i] as string,
                meta: {percent: 100}
            });
        }
        const centralDirLength = this.bytesWritten - localDirLength;

        const dirEnd = generateCentralDirectoryEnd(
            this.dirRecords.length,
            centralDirLength,
            localDirLength,
            this.zipComment,
            this.encodeFileName
        );

        this.push({
            data: dirEnd,
            meta: {percent: 100}
        });
    }

    /**
     * Prepare the next source to be read.
     */
    prepareNextSource(): void {
        this.previous = this._sources.shift() ?? null;
        if (!this.previous) {
            return;
        }
        this.openedSource(this.previous.streamInfo);
        if (this.isPaused) {
            this.previous.pause();
        } else {
            this.previous.resume();
        }
    }

    override registerPrevious(previous: GenericWorker): this {
        this._sources.push(previous);

        previous.on('data', chunk => {
            this.processChunk(chunk);
        });
        previous.on('end', () => {
            this.closedSource((this.previous as GenericWorker).streamInfo);
            if (this._sources.length) {
                this.prepareNextSource();
            } else {
                this.end();
            }
        });
        previous.on('error', e => {
            this.error(e);
        });
        return this;
    }

    override resume(): boolean {
        if (!super.resume()) {
            return false;
        }

        if (!this.previous && this._sources.length) {
            this.prepareNextSource();
            return true;
        }
        if (!this.previous && !this._sources.length && !this.generatedError) {
            this.end();
            return true;
        }
        return false;
    }

    override error(e: Error): boolean {
        const sources = this._sources;
        if (!super.error(e)) {
            return false;
        }
        for (let i = 0; i < sources.length; i++) {
            try {
                (sources[i] as GenericWorker).error(e);
            } catch {
                // the `error` exploded, nothing to do
            }
        }
        return true;
    }

    override lock(): void {
        super.lock();
        const sources = this._sources;
        for (let i = 0; i < sources.length; i++) {
            (sources[i] as GenericWorker).lock();
        }
    }
}
