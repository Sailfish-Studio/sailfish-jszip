import readerFor from './reader/readerFor.ts';
import type {DataReader} from './reader/DataReader.ts';
import * as signature from './signature.ts';
import support from './support.ts';
import type {DataType, ExtraField, ResolvedLoadOptions} from './types.ts';
import * as utils from './utils.ts';
import {ZipEntry} from './zipEntry.ts';

/**
 * All the entries in the zip file.
 */
export class ZipEntries {
    files: ZipEntry[];
    loadOptions: ResolvedLoadOptions;

    reader!: DataReader;
    diskNumber!: number;
    diskWithCentralDirStart!: number;
    centralDirRecordsOnThisDisk!: number;
    centralDirRecords!: number;
    centralDirSize!: number;
    centralDirOffset!: number;
    zipCommentLength!: number;
    zipComment!: string;
    zip64!: boolean;
    zip64EndOfCentralSize!: number;
    zip64ExtensibleData!: Record<number, ExtraField>;
    diskWithZip64CentralDirStart!: number;
    relativeOffsetEndOfZip64CentralDir!: number;
    disksCount!: number;

    constructor(loadOptions: ResolvedLoadOptions) {
        this.files = [];
        this.loadOptions = loadOptions;
    }

    /**
     * Check that the reader is on the specified signature.
     */
    checkSignature(expectedSignature: string): void {
        if (!this.reader.readAndCheckSignature(expectedSignature)) {
            this.reader.index -= 4;
            const actualSignature = this.reader.readString(4);
            throw new Error(
                'Corrupted zip or bug: unexpected signature ' +
                    '(' +
                    utils.pretty(actualSignature) +
                    ', expected ' +
                    utils.pretty(expectedSignature) +
                    ')'
            );
        }
    }

    /**
     * Check if the given signature is at the given index.
     */
    isSignature(askedIndex: number, expectedSignature: string): boolean {
        const currentIndex = this.reader.index;
        this.reader.setIndex(askedIndex);
        const actualSignature = this.reader.readString(4);
        const result = actualSignature === expectedSignature;
        this.reader.setIndex(currentIndex);
        return result;
    }

    /**
     * Read the end of the central directory.
     */
    readBlockEndOfCentral(): void {
        this.diskNumber = this.reader.readInt(2);
        this.diskWithCentralDirStart = this.reader.readInt(2);
        this.centralDirRecordsOnThisDisk = this.reader.readInt(2);
        this.centralDirRecords = this.reader.readInt(2);
        this.centralDirSize = this.reader.readInt(4);
        this.centralDirOffset = this.reader.readInt(4);

        this.zipCommentLength = this.reader.readInt(2);
        // warning : the encoding depends of the system locale
        // On a linux machine with LANG=en_US.utf8, this field is utf8 encoded.
        // On a windows machine, this field is encoded with the localized windows code page.
        const zipComment = this.reader.readData(this.zipCommentLength);
        const decodeParamType = support.uint8array ? 'uint8array' : 'array';
        // To get consistent behavior with the generation part, we will assume that
        // this is utf8 encoded unless specified otherwise.
        const decodeContent = utils.transformTo(decodeParamType, zipComment);
        this.zipComment = this.loadOptions.decodeFileName(decodeContent);
    }

    /**
     * Read the end of the Zip 64 central directory.
     * Not merged with the method readEndOfCentral :
     * The end of central can coexist with its Zip64 brother,
     * I don't want to read the wrong number of bytes !
     */
    readBlockZip64EndOfCentral(): void {
        this.zip64EndOfCentralSize = this.reader.readInt(8);
        this.reader.skip(4);
        // this.versionMadeBy = this.reader.readString(2);
        // this.versionNeeded = this.reader.readInt(2);
        this.diskNumber = this.reader.readInt(4);
        this.diskWithCentralDirStart = this.reader.readInt(4);
        this.centralDirRecordsOnThisDisk = this.reader.readInt(8);
        this.centralDirRecords = this.reader.readInt(8);
        this.centralDirSize = this.reader.readInt(8);
        this.centralDirOffset = this.reader.readInt(8);

        this.zip64ExtensibleData = {};
        const extraDataSize = this.zip64EndOfCentralSize - 44;
        let index = 0;
        while (index < extraDataSize) {
            const extraFieldId = this.reader.readInt(2);
            const extraFieldLength = this.reader.readInt(4);
            const extraFieldValue = this.reader.readData(extraFieldLength);
            this.zip64ExtensibleData[extraFieldId] = {
                id: extraFieldId,
                length: extraFieldLength,
                value: extraFieldValue
            };
        }
    }

    /**
     * Read the end of the Zip 64 central directory locator.
     */
    readBlockZip64EndOfCentralLocator(): void {
        this.diskWithZip64CentralDirStart = this.reader.readInt(4);
        this.relativeOffsetEndOfZip64CentralDir = this.reader.readInt(8);
        this.disksCount = this.reader.readInt(4);
        if (this.disksCount > 1) {
            throw new Error('Multi-volumes zip are not supported');
        }
    }

    /**
     * Read the local files, based on the offset read in the central part.
     */
    readLocalFiles(): void {
        for (let i = 0; i < this.files.length; i++) {
            const file = this.files[i] as ZipEntry;
            this.reader.setIndex(file.localHeaderOffset);
            this.checkSignature(signature.LOCAL_FILE_HEADER);
            file.readLocalPart(this.reader);
            file.handleUTF8();
            file.processAttributes();
        }
    }

    /**
     * Read the central directory.
     */
    readCentralDir(): void {
        this.reader.setIndex(this.centralDirOffset);
        while (this.reader.readAndCheckSignature(signature.CENTRAL_FILE_HEADER)) {
            const file = new ZipEntry(
                {
                    zip64: this.zip64
                },
                this.loadOptions
            );
            file.readCentralPart(this.reader);
            this.files.push(file);
        }

        if (this.centralDirRecords !== this.files.length) {
            if (this.centralDirRecords !== 0 && this.files.length === 0) {
                // We expected some records but couldn't find ANY.
                // This is really suspicious, as if something went wrong.
                throw new Error(
                    'Corrupted zip or bug: expected ' +
                        this.centralDirRecords +
                        ' records in central dir, got ' +
                        this.files.length
                );
            }
        }
    }

    /**
     * Read the end of central directory.
     */
    readEndOfCentral(): void {
        let offset = this.reader.lastIndexOfSignature(signature.CENTRAL_DIRECTORY_END);
        if (offset < 0) {
            // Check if the content is a truncated zip or complete garbage.
            // A "LOCAL_FILE_HEADER" is not required at the beginning (auto
            // extractible zip for example) but it can give a good hint.
            // If an ajax request was used without responseType, we will also
            // get unreadable data.
            const isGarbage = !this.isSignature(0, signature.LOCAL_FILE_HEADER);

            if (isGarbage) {
                throw new Error("Corrupted zip: can't find zip signature or end of central directory");
            } else {
                throw new Error("Corrupted zip: can't find end of central directory");
            }
        }
        this.reader.setIndex(offset);
        const endOfCentralDirOffset = offset;
        this.checkSignature(signature.CENTRAL_DIRECTORY_END);
        this.readBlockEndOfCentral();

        /* extract from the zip spec :
            4)  If one of the fields in the end of central directory
                record is too small to hold required data, the field
                should be set to -1 (0xFFFF or 0xFFFFFFFF) and the
                ZIP64 format record should be created.
            5)  The end of central directory record and the
                Zip64 end of central directory locator record must
                reside on the same disk when splitting or spanning
                an archive.
         */
        if (
            this.diskNumber === utils.MAX_VALUE_16BITS ||
            this.diskWithCentralDirStart === utils.MAX_VALUE_16BITS ||
            this.centralDirRecordsOnThisDisk === utils.MAX_VALUE_16BITS ||
            this.centralDirRecords === utils.MAX_VALUE_16BITS ||
            this.centralDirSize === utils.MAX_VALUE_32BITS ||
            this.centralDirOffset === utils.MAX_VALUE_32BITS
        ) {
            this.zip64 = true;

            /*
            Warning : the zip64 extension is supported, but ONLY if the 64bits integer read from
            the zip file can fit into a 32bits integer. This cannot be solved : JavaScript represents
            all numbers as 64-bit double precision IEEE 754 floating point numbers.
            So, we have 53bits for integers and bitwise operations treat everything as 32bits.
            see https://developer.mozilla.org/en-US/docs/JavaScript/Reference/Operators/Bitwise_Operators
            and http://www.ecma-international.org/publications/files/ECMA-ST/ECMA-262.pdf section 8.5
            */

            // should look for a zip64 EOCD locator
            offset = this.reader.lastIndexOfSignature(signature.ZIP64_CENTRAL_DIRECTORY_LOCATOR);
            if (offset < 0) {
                throw new Error("Corrupted zip: can't find the ZIP64 end of central directory locator");
            }
            this.reader.setIndex(offset);
            this.checkSignature(signature.ZIP64_CENTRAL_DIRECTORY_LOCATOR);
            this.readBlockZip64EndOfCentralLocator();

            // now the zip64 EOCD record
            if (
                !this.isSignature(
                    this.relativeOffsetEndOfZip64CentralDir,
                    signature.ZIP64_CENTRAL_DIRECTORY_END
                )
            ) {
                this.relativeOffsetEndOfZip64CentralDir = this.reader.lastIndexOfSignature(
                    signature.ZIP64_CENTRAL_DIRECTORY_END
                );
                if (this.relativeOffsetEndOfZip64CentralDir < 0) {
                    throw new Error("Corrupted zip: can't find the ZIP64 end of central directory");
                }
            }
            this.reader.setIndex(this.relativeOffsetEndOfZip64CentralDir);
            this.checkSignature(signature.ZIP64_CENTRAL_DIRECTORY_END);
            this.readBlockZip64EndOfCentral();
        }

        let expectedEndOfCentralDirOffset = this.centralDirOffset + this.centralDirSize;
        if (this.zip64) {
            expectedEndOfCentralDirOffset += 20; // end of central dir 64 locator
            expectedEndOfCentralDirOffset +=
                12 /* should not include the leading 12 bytes */ + this.zip64EndOfCentralSize;
        }

        const extraBytes = endOfCentralDirOffset - expectedEndOfCentralDirOffset;

        if (extraBytes > 0) {
            if (this.isSignature(endOfCentralDirOffset, signature.CENTRAL_FILE_HEADER)) {
                // The offsets seem wrong, but we have something at the specified offset.
                // So… we keep it.
            } else {
                // the offset is wrong, update the "zero" of the reader
                // this happens if data has been prepended (crx files for example)
                this.reader.zero = extraBytes;
            }
        } else if (extraBytes < 0) {
            throw new Error('Corrupted zip: missing ' + Math.abs(extraBytes) + ' bytes.');
        }
    }

    prepareReader(data: DataType): void {
        this.reader = readerFor(data);
    }

    /**
     * Attempt to parse a zip without a central directory.
     */
    tryRecoverCorruptedZip(): void {
        // Undo anything done by the central directory reader
        this.reader.setIndex(0);
        this.files = [];

        // Zip comment is in central directory, so we have no comment
        this.zipCommentLength = 0;
        this.zipComment = '';

        let possibleHeaders = 0;

        // Without central directory, have to just search for file entry magic bytes
        const length = this.reader.length;
        for (let i = 0; i < length - 4; i++) {
            if (
                this.reader.byteAt(i) === 0x50 &&
                this.reader.byteAt(i + 1) === 0x4b &&
                this.reader.byteAt(i + 2) === 0x03 &&
                this.reader.byteAt(i + 3) === 0x04
            ) {
                possibleHeaders++;
                const zipEntry = this.tryRecoverFileEntry(i);
                if (zipEntry) {
                    this.files.push(zipEntry);
                }
            }
        }

        if (this.files.length === 0) {
            if (possibleHeaders === 0) {
                throw new Error('Corrupted zip: no central directory or any file headers');
            }
            throw new Error(
                'Corrupted zip: no central directory, and ' +
                    possibleHeaders +
                    ' possible local headers could not be recovered'
            );
        }
    }

    /**
     * Attempts to read a zip entry from only the local header.
     */
    tryRecoverFileEntry(index: number): ZipEntry | null {
        this.reader.setIndex(index);

        const zipEntry = new ZipEntry(
            {
                zip64: this.zip64
            },
            this.loadOptions
        );

        try {
            zipEntry.readLocalPartFromCorruptedZip(this.reader);
            zipEntry.handleUTF8();
            zipEntry.processAttributes();
            return zipEntry;
        } catch (error) {
            // Invalid entry. Ignore it.
            if (this.loadOptions.onUnrecoverableFileEntry) {
                this.loadOptions.onUnrecoverableFileEntry(
                    error instanceof Error ? error : new Error(String(error))
                );
            }
            return null;
        }
    }

    /**
     * Read a zip file and create ZipEntries.
     */
    load(data: DataType): void {
        this.prepareReader(data);

        try {
            this.readEndOfCentral();
            this.readCentralDir();
            this.readLocalFiles();
        } catch (centralDirectoryError) {
            if (this.loadOptions.recoverCorrupted) {
                if (this.loadOptions.onCorruptCentralDirectory) {
                    this.loadOptions.onCorruptCentralDirectory(
                        centralDirectoryError instanceof Error
                            ? centralDirectoryError
                            : new Error(String(centralDirectoryError))
                    );
                }

                this.tryRecoverCorruptedZip();
            } else {
                throw centralDirectoryError;
            }
        }
    }
}
