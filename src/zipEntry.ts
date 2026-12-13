import crc32fn from './crc32.ts';
import compressions from './compressions.ts';
import {CompressedObject} from './compressedObject.ts';
import readerFor from './reader/readerFor.ts';
import type {DataReader} from './reader/DataReader.ts';
import * as signature from './signature.ts';
import support from './support.ts';
import type {
    Compression,
    DataType,
    ExtraField,
    ResolvedLoadOptions,
    ZipEntryOptions
} from './types.ts';
import * as utf8 from './utf8.ts';
import * as utils from './utils.ts';

const MADE_BY_DOS = 0x00;
const MADE_BY_UNIX = 0x03;

/**
 * Find a compression registered in JSZip.
 */
function findCompression(compressionMethod: string): Compression | null {
    for (const method in compressions) {
        if (!Object.prototype.hasOwnProperty.call(compressions, method)) {
            continue;
        }
        const compression = compressions[method];
        if (compression && compression.magic === compressionMethod) {
            return compression;
        }
    }
    return null;
}

/**
 * An entry in the zip file.
 */
export class ZipEntry {
    options: ZipEntryOptions;
    loadOptions: ResolvedLoadOptions;

    versionMadeBy!: number;
    bitFlag!: number;
    compressionMethod!: string;
    date!: Date;
    crc32!: number;
    compressedSize!: number;
    uncompressedSize!: number;
    fileName!: DataType;
    fileNameLength!: number;
    fileComment!: DataType;
    fileCommentLength!: number;
    extraFieldsLength!: number;
    extraFields!: Record<number, ExtraField>;
    diskNumberStart!: number;
    internalFileAttributes!: number;
    externalFileAttributes!: number;
    localHeaderOffset!: number;
    fileNameStr!: string;
    fileCommentStr!: string;
    dir!: boolean;
    unixPermissions!: number | null;
    dosPermissions!: number | null;
    decompressed!: CompressedObject;

    constructor(options: ZipEntryOptions, loadOptions: ResolvedLoadOptions) {
        this.options = options;
        this.loadOptions = loadOptions;
    }

    /**
     * say if the file is encrypted.
     */
    isEncrypted(): boolean {
        // bit 1 is set
        return (this.bitFlag & 0x0001) === 0x0001;
    }

    /**
     * say if the file has utf-8 filename/comment.
     */
    useUTF8(): boolean {
        // bit 11 is set
        return (this.bitFlag & 0x0800) === 0x0800;
    }

    /**
     * Read the local part of a zip file and add the info in this object.
     */
    readLocalPart(reader: DataReader): void {
        // we already know everything from the central dir !
        // If the central dir data are false, we are doomed.
        // On the bright side, the local part is scary  : zip64, data descriptors, both, etc.
        // The less data we get here, the more reliable this should be.
        // Let's skip the whole header and dash to the data !
        reader.skip(22);
        // in some zip created on windows, the filename stored in the central dir contains \ instead of /.
        // Strangely, the filename here is OK.
        this.fileNameLength = reader.readInt(2);
        const localExtraFieldsLength = reader.readInt(2); // can't be sure this will be the same as the central dir
        // the fileName is stored as binary data, the handleUTF8 method will take care of the encoding.
        this.fileName = reader.readData(this.fileNameLength);
        reader.skip(localExtraFieldsLength);

        if (this.compressedSize === -1 || this.uncompressedSize === -1) {
            throw new Error(
                "Bug or corrupted zip : didn't get enough information from the central directory " +
                    '(compressedSize === -1 || uncompressedSize === -1)'
            );
        }

        const compression = findCompression(this.compressionMethod);
        if (compression === null) {
            // no compression found
            throw new Error(
                'Corrupted zip : compression ' +
                    utils.pretty(this.compressionMethod) +
                    ' unknown (inner file : ' +
                    (utils.transformTo('string', this.fileName) as string) +
                    ')'
            );
        }
        this.decompressed = new CompressedObject(
            this.compressedSize,
            this.uncompressedSize,
            this.crc32,
            compression,
            reader.readData(this.compressedSize)
        );
    }

    /**
     * Read the central part of a zip file and add the info in this object.
     */
    readCentralPart(reader: DataReader): void {
        this.versionMadeBy = reader.readInt(2);
        reader.skip(2);
        // this.versionNeeded = reader.readInt(2);
        this.bitFlag = reader.readInt(2);
        this.compressionMethod = reader.readString(2);
        this.date = reader.readDate();
        this.crc32 = reader.readInt(4);
        this.compressedSize = reader.readInt(4);
        this.uncompressedSize = reader.readInt(4);
        const fileNameLength = reader.readInt(2);
        this.extraFieldsLength = reader.readInt(2);
        this.fileCommentLength = reader.readInt(2);
        this.diskNumberStart = reader.readInt(2);
        this.internalFileAttributes = reader.readInt(2);
        this.externalFileAttributes = reader.readInt(4);
        this.localHeaderOffset = reader.readInt(4);

        if (this.isEncrypted()) {
            throw new Error('Encrypted zip are not supported');
        }

        // will be read in the local part, see the comments there
        reader.skip(fileNameLength);
        this.readExtraFields(reader);
        this.parseZIP64ExtraField();
        this.fileComment = reader.readData(this.fileCommentLength);
    }

    /**
     * Reads the local part of a zip file. Used when the central part of the zip is missing.
     */
    readLocalPartFromCorruptedZip(reader: DataReader): void {
        // Read everything in the possible header
        reader.readAndCheckSignature(signature.LOCAL_FILE_HEADER);
        this.versionMadeBy = reader.readInt(2);
        this.bitFlag = reader.readInt(2);
        this.compressionMethod = reader.readString(2);
        this.date = reader.readDate();
        this.crc32 = reader.readInt(4);
        this.compressedSize = reader.readInt(4);
        this.uncompressedSize = reader.readInt(4);
        this.fileNameLength = reader.readInt(2);
        this.extraFieldsLength = reader.readInt(2);
        this.fileName = reader.readData(this.fileNameLength);
        this.readExtraFields(reader);
        this.parseZIP64ExtraField();

        // TODO: more checks to verify that the header makes sense

        const compression = findCompression(this.compressionMethod);
        if (compression === null) {
            throw new Error(
                'Corrupted zip : compression ' +
                    utils.pretty(this.compressionMethod) +
                    ' unknown (inner file : ' +
                    (utils.transformTo('string', this.fileName) as string) +
                    ')'
            );
        }
        this.decompressed = new CompressedObject(
            this.compressedSize,
            this.uncompressedSize,
            this.crc32,
            compression,
            reader.readData(this.compressedSize)
        );
    }

    /**
     * Parse the external file attributes and get the unix/dos permissions.
     */
    processAttributes(): void {
        this.unixPermissions = null;
        this.dosPermissions = null;
        const madeBy = this.versionMadeBy >> 8;

        // Check if we have the DOS directory flag set.
        // We look for it in the DOS and UNIX permissions
        // but some unknown platform could set it as a compatibility flag.
        this.dir = (this.externalFileAttributes & 0x0010) !== 0;

        if (madeBy === MADE_BY_DOS) {
            // first 6 bits (0 to 5)
            this.dosPermissions = this.externalFileAttributes & 0x3f;
        }

        if (madeBy === MADE_BY_UNIX) {
            this.unixPermissions = (this.externalFileAttributes >> 16) & 0xffff;
            // the octal permissions are in (this.unixPermissions & 0x01FF).toString(8);
        }

        // fail safe : if the name ends with a / it probably means a folder
        if (!this.dir && this.fileNameStr.slice(-1) === '/') {
            this.dir = true;
        }
    }

    /**
     * Parse the ZIP64 extra field and merge the info in the current ZipEntry.
     */
    parseZIP64ExtraField(): void {
        if (!this.extraFields[0x0001]) {
            return;
        }

        // should be something, preparing the extra reader
        const extraReader = readerFor(this.extraFields[0x0001].value);

        // I really hope that these 64bits integer can fit in 32 bits integer, because js
        // won't let us have more.
        if (this.uncompressedSize === utils.MAX_VALUE_32BITS) {
            this.uncompressedSize = extraReader.readInt(8);
        }
        if (this.compressedSize === utils.MAX_VALUE_32BITS) {
            this.compressedSize = extraReader.readInt(8);
        }
        if (this.localHeaderOffset === utils.MAX_VALUE_32BITS) {
            this.localHeaderOffset = extraReader.readInt(8);
        }
        if (this.diskNumberStart === utils.MAX_VALUE_32BITS) {
            this.diskNumberStart = extraReader.readInt(4);
        }
    }

    /**
     * Read the extra fields of the zip entry.
     */
    readExtraFields(reader: DataReader): void {
        const end = reader.index + this.extraFieldsLength;

        if (!this.extraFields) {
            this.extraFields = {};
        }

        while (reader.index + 4 < end) {
            const extraFieldId = reader.readInt(2);
            const extraFieldLength = reader.readInt(2);
            const extraFieldValue = reader.readData(extraFieldLength);

            this.extraFields[extraFieldId] = {
                id: extraFieldId,
                length: extraFieldLength,
                value: extraFieldValue
            };
        }

        reader.setIndex(end);
    }

    /**
     * Apply an UTF8 transformation if needed.
     */
    handleUTF8(): void {
        const decodeParamType = support.uint8array ? 'uint8array' : 'array';
        if (this.useUTF8()) {
            this.fileNameStr = utf8.utf8decode(this.fileName);
            this.fileCommentStr = utf8.utf8decode(this.fileComment);
        } else {
            const upath = this.findExtraFieldUnicodePath();
            if (upath !== null) {
                this.fileNameStr = upath;
            } else {
                // ASCII text or unsupported code page
                const fileNameByteArray = utils.transformTo(decodeParamType, this.fileName);
                this.fileNameStr = this.loadOptions.decodeFileName(fileNameByteArray);
            }

            const ucomment = this.findExtraFieldUnicodeComment();
            if (ucomment !== null) {
                this.fileCommentStr = ucomment;
            } else {
                // ASCII text or unsupported code page
                const commentByteArray = utils.transformTo(decodeParamType, this.fileComment);
                this.fileCommentStr = this.loadOptions.decodeFileName(commentByteArray);
            }
        }
    }

    /**
     * Find the unicode path declared in the extra field, if any.
     */
    findExtraFieldUnicodePath(): string | null {
        const upathField = this.extraFields[0x7075];
        if (upathField) {
            const extraReader = readerFor(upathField.value);

            // wrong version
            if (extraReader.readInt(1) !== 1) {
                return null;
            }

            // the crc of the filename changed, this field is out of date.
            if (crc32fn(this.fileName) !== extraReader.readInt(4)) {
                return null;
            }

            return utf8.utf8decode(extraReader.readData(upathField.length - 5));
        }
        return null;
    }

    /**
     * Find the unicode comment declared in the extra field, if any.
     */
    findExtraFieldUnicodeComment(): string | null {
        const ucommentField = this.extraFields[0x6375];
        if (ucommentField) {
            const extraReader = readerFor(ucommentField.value);

            // wrong version
            if (extraReader.readInt(1) !== 1) {
                return null;
            }

            // the crc of the comment changed, this field is out of date.
            if (crc32fn(this.fileComment) !== extraReader.readInt(4)) {
                return null;
            }

            return utf8.utf8decode(extraReader.readData(ucommentField.length - 5));
        }
        return null;
    }
}
