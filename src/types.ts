/**
 * Shared types for the JSZip implementation.
 */

/** Binary data shapes supported by JSZip without any conversion. */
export type DataType = string | number[] | Uint8Array;

/** The input accepted by public file/load APIs before normalisation. */
export type InputData = DataType | ArrayBuffer | Blob | Promise<DataType | ArrayBuffer | Blob>;

/** The type names used by the internal conversion helpers. */
export type InputType = 'string' | 'array' | 'arraybuffer' | 'uint8array' | 'nodebuffer';

/** The type names a JSZip output can be converted to. */
export type OutputType = InputType;

/**
 * The types the internal worker chain may convert chunks to. Chunks are always
 * handed to the next worker as binary data, never as a raw `ArrayBuffer`.
 */
export type TransformTarget = Exclude<InputType, 'arraybuffer'>;

/** Metadata attached to every chunk flowing through the worker chain. */
export interface StreamMeta {
    percent?: number;
    currentFile?: string | null;
    [key: string]: unknown;
}

/** A chunk flowing through the worker chain. */
export interface WorkerChunk {
    data: DataType;
    meta: StreamMeta;
}

/** Extra stream metadata accumulated by the workers. */
export interface StreamInfo {
    [key: string]: unknown;
}

/** Options passed to the deflate compressor. */
export interface CompressionOptions {
    level?: number;
    [key: string]: unknown;
}

/**
 * A compression method (STORE or DEFLATE). Declared structurally so the stream
 * modules do not have to import each other.
 */
export interface Compression {
    magic: string;
    compressWorker(compressionOptions: CompressionOptions): import('./stream/GenericWorker.ts').GenericWorker;
    uncompressWorker(): import('./stream/GenericWorker.ts').GenericWorker;
}

/** Options accepted by a generated file entry. */
export interface FileOptions {
    base64?: boolean;
    binary?: boolean;
    dir?: boolean;
    createFolders?: boolean;
    date?: Date | null;
    compression?: string | null;
    compressionOptions?: CompressionOptions | null;
    comment?: string | null;
    unixPermissions?: number | string | null;
    dosPermissions?: number | null;
    optimizedBinaryString?: boolean;
}

/** Options accepted by `JSZip#loadAsync`. */
export interface LoadOptions {
    base64?: boolean;
    checkCRC32?: boolean;
    optimizedBinaryString?: boolean;
    createFolders?: boolean;
    decodeFileName?: (bytes: DataType) => string;
    recoverCorrupted?: boolean;
    onCorruptCentralDirectory?: (error: Error) => void;
    onUnrecoverableFileEntry?: (error: Error) => void;
}

/** Options accepted by parse functions. */
export type Options = FileOptions & LoadOptions;

/** A metadata description of a file entry used while generating a zip. */
export interface FileInfo {
    name: string;
    dir: boolean;
    date: Date;
    comment: string;
    unixPermissions: number | string | null;
    dosPermissions: number | null;
}

/** Metadata for one progress update. */
export interface JSZipMetadata {
    percent: number;
    currentFile: string | null;
}

export type OnUpdateCallback = (metadata: JSZipMetadata) => void;

/** The output types and their JavaScript representations. */
export interface OutputByType {
    base64: string;
    string: string;
    text: string;
    binarystring: string;
    array: number[];
    uint8array: Uint8Array;
    arraybuffer: ArrayBuffer;
    blob: Blob;
    nodebuffer: Buffer;
}

/** The input types and their JavaScript representations. */
export interface InputByType {
    base64: string;
    string: string;
    text: string;
    binarystring: string;
    array: number[];
    uint8array: Uint8Array;
    arraybuffer: ArrayBuffer;
    blob: Blob;
    nodebuffer: Buffer;
}

/** The subset of `ZipObject` used while generating a zip file. */
export interface ZipSourceObject {
    dir: boolean;
    date: Date;
    comment: string | null;
    unixPermissions: number | string | null;
    dosPermissions: number | null;
    options: {
        compression?: string | null;
        compressionOptions?: CompressionOptions | null;
    };
    _compressWorker(compression: Compression, compressionOptions: CompressionOptions): import('./stream/GenericWorker.ts').GenericWorker;
}

/** The subset of `JSZip` used while generating a zip file. */
export interface ZipSource {
    forEach(cb: (relativePath: string, file: ZipSourceObject) => void): void;
}

/** Function used to encode file names and comments. */
export type EncodeFileName = (name: string) => DataType;

/** Options resolved from the user supplied load options. */
export interface ResolvedLoadOptions {
    base64: boolean;
    checkCRC32: boolean;
    optimizedBinaryString: boolean;
    createFolders: boolean;
    decodeFileName: (bytes: DataType) => string;
    recoverCorrupted?: boolean;
    onCorruptCentralDirectory?: (error: Error) => void;
    onUnrecoverableFileEntry?: (error: Error) => void;
}

/** An extra field of a zip entry. */
export interface ExtraField {
    id: number;
    length: number;
    value: DataType;
}

/** Options for a single zip entry. */
export interface ZipEntryOptions {
    zip64?: boolean;
}
