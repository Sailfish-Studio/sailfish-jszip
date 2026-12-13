import defaults from './defaults.ts';
import type {Defaults} from './defaults.ts';
import external from './external.ts';
import type {External} from './external.ts';
import {generateWorker} from './generate/index.ts';
import load from './load.ts';
import * as nodejsUtils from './nodejsUtils.ts';
import {NodejsStreamInputAdapter} from './nodejs/NodejsStreamInputAdapter.ts';
import type {NodejsStreamOutputAdapter} from './nodejs/NodejsStreamOutputAdapter.ts';
import {GenericWorker} from './stream/GenericWorker.ts';
import {StreamHelper} from './stream/StreamHelper.ts';
import support from './support.ts';
import type {Support} from './support.ts';
import type {
    CompressionOptions,
    DataType,
    EncodeFileName,
    FileOptions,
    InputData,
    LoadOptions,
    OnUpdateCallback,
    OutputByType,
    OutputType
} from './types.ts';
import {CompressedObject} from './compressedObject.ts';
import * as utf8 from './utf8.ts';
import * as utils from './utils.ts';
import {ZipObject} from './zipObject.ts';

/** The options accepted by `JSZip#generateInternalStream` and friends. */
export interface GenerateOptions {
    streamFiles?: boolean;
    compression?: string;
    compressionOptions?: CompressionOptions | null;
    type?: string;
    platform?: string;
    comment?: string | null;
    mimeType?: string;
    encodeFileName?: EncodeFileName;
}

interface ResolvedGenerateOptions {
    streamFiles: boolean;
    compression: string;
    compressionOptions: CompressionOptions | null;
    type: string;
    platform: string;
    comment: string | null;
    mimeType: string;
    encodeFileName: EncodeFileName;
}

type ResolvedFileOptions = Required<
    Pick<
        FileOptions,
        | 'base64'
        | 'binary'
        | 'dir'
        | 'createFolders'
        | 'date'
        | 'compression'
        | 'compressionOptions'
        | 'comment'
        | 'unixPermissions'
        | 'dosPermissions'
    >
> & {optimizedBinaryString?: boolean};

type FileData = InputData | CompressedObject | GenericWorker | NodeJS.ReadableStream | null;

/**
 * Find the parent folder of the path.
 */
function parentFolder(path: string): string {
    if (path.slice(-1) === '/') {
        path = path.substring(0, path.length - 1);
    }
    const lastSlash = path.lastIndexOf('/');
    return lastSlash > 0 ? path.substring(0, lastSlash) : '';
}

/**
 * Returns the path with a slash at the end.
 */
function forceTrailingSlash(path: string): string {
    if (path.slice(-1) !== '/') {
        path += '/';
    }
    return path;
}

/**
 * Cross-window, cross-Node-context regular expression detection.
 */
function isRegExp(object: unknown): object is RegExp {
    return Object.prototype.toString.call(object) === '[object RegExp]';
}

/**
 * Add a file in the current folder.
 */
function fileAdd(zip: JSZip, name: string, data: FileData, originalOptions?: FileOptions): ZipObject {
    // be sure sub folders exist
    let dataType = utils.getTypeOf(data);

    /*
     * Correct options.
     */

    const o = utils.extend<ResolvedFileOptions>(originalOptions ?? {}, defaults);
    // Upstream JSZip defaults to current date which makes zips non-deterministic unless
    // user overwrites dates themselves. Instead, we'll default to this arbitrary constant
    // date. It comes from commit 19fbe1140c147adb830751d90fbf5b2332de8c07.
    o.date = o.date || new Date(1716106843000);
    if (o.compression !== null) {
        o.compression = o.compression.toUpperCase();
    }

    if (typeof o.unixPermissions === 'string') {
        o.unixPermissions = parseInt(o.unixPermissions, 8);
    }

    // UNX_IFDIR  0040000 see zipinfo.c
    if (o.unixPermissions && (Number(o.unixPermissions) & 0x4000)) {
        o.dir = true;
    }
    // Bit 4    Directory
    if (o.dosPermissions && (o.dosPermissions & 0x0010)) {
        o.dir = true;
    }

    if (o.dir) {
        name = forceTrailingSlash(name);
    }
    const parent = o.createFolders ? parentFolder(name) : '';
    if (parent) {
        folderAdd(zip, parent, true);
    }

    const isUnicodeString = dataType === 'string' && o.binary === false && o.base64 === false;
    if (!originalOptions || typeof originalOptions.binary === 'undefined') {
        o.binary = !isUnicodeString;
    }

    const isCompressedEmpty = data instanceof CompressedObject && data.uncompressedSize === 0;

    if (isCompressedEmpty || o.dir || !data || (data as {length?: number}).length === 0) {
        o.base64 = false;
        o.binary = true;
        data = '';
        o.compression = 'STORE';
        dataType = 'string';
    }

    /*
     * Convert content to fit.
     */

    let zipObjectContent: DataType | CompressedObject | GenericWorker;
    if (data instanceof CompressedObject || data instanceof GenericWorker) {
        zipObjectContent = data;
    } else if (nodejsUtils.isNode && nodejsUtils.isStream(data)) {
        zipObjectContent = new NodejsStreamInputAdapter(name, data);
    } else {
        zipObjectContent = utils.prepareContent(
            name,
            data,
            o.binary,
            o.optimizedBinaryString,
            o.base64
        ) as unknown as DataType;
    }

    const object = new ZipObject(name, zipObjectContent, {
        dir: o.dir,
        date: o.date,
        comment: o.comment,
        unixPermissions: o.unixPermissions,
        dosPermissions: o.dosPermissions,
        binary: o.binary,
        compression: o.compression,
        compressionOptions: o.compressionOptions
    });
    zip.files[name] = object;
    return object;
}

/**
 * Add a (sub) folder in the current folder.
 */
function folderAdd(zip: JSZip, name: string, createFolders?: boolean): ZipObject {
    createFolders = typeof createFolders !== 'undefined' ? createFolders : defaults.createFolders;

    name = forceTrailingSlash(name);

    // Does this folder already exist?
    if (!zip.files[name]) {
        fileAdd(zip, name, null, {
            dir: true,
            createFolders: createFolders
        });
    }
    return zip.files[name] as ZipObject;
}

/**
 * Representation a of zip file in js
 */
export class JSZip {
    /** The files contained in this zip file, keyed by path. */
    files: Record<string, ZipObject>;
    /** The comment attached to the whole zip file. */
    comment: string | null;
    /** Where we are in the hierarchy. */
    root: string;

    static support: Support;
    static defaults: Defaults;
    static external: External;

    constructor(...args: unknown[]) {
        if (args.length) {
            throw new Error(
                'The constructor with parameters has been removed in JSZip 3.0, please check the upgrade guide.'
            );
        }

        // object containing the files :
        // {
        //   "folder/" : {...},
        //   "folder/data.txt" : {...}
        // }
        // NOTE: we use a null prototype because we do not
        // want filenames like "toString" coming from a zip file
        // to overwrite methods and attributes in a normal Object.
        this.files = Object.create(null) as Record<string, ZipObject>;

        this.comment = null;

        // Where we are in the hierarchy
        this.root = '';
    }

    clone(): JSZip {
        const newObj = new JSZip();
        for (const key in this) {
            const value = (this as unknown as Record<string, unknown>)[key];
            if (typeof value !== 'function') {
                (newObj as unknown as Record<string, unknown>)[key] = value;
            }
        }
        return newObj;
    }

    /**
     * @deprecated This method has been removed in JSZip 3.0.
     */
    load(_data?: unknown, _options?: unknown): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    /**
     * Call a callback function for each entry at this folder level.
     */
    forEach(cb: (relativePath: string, file: ZipObject) => void): void {
        for (const filename in this.files) {
            const file = this.files[filename] as ZipObject;
            const relativePath = filename.slice(this.root.length, filename.length);
            if (relativePath && filename.slice(0, this.root.length) === this.root) {
                // the file is in the current root
                cb(relativePath, file);
            }
        }
    }

    /**
     * Filter nested files/folders with the specified function.
     */
    filter(search: (relativePath: string, file: ZipObject) => boolean): ZipObject[] {
        const result: ZipObject[] = [];
        this.forEach((relativePath, entry) => {
            if (search(relativePath, entry)) {
                // the file matches the function
                result.push(entry);
            }
        });
        return result;
    }

    /**
     * Add a file to the zip file, or search a file.
     */
    file(name: string): ZipObject | null;
    file(name: RegExp): ZipObject[];
    file(
        name: string,
        data: FileData | InputData,
        options?: FileOptions
    ): this;
    file(name: string | RegExp, data?: FileData | InputData, options?: FileOptions): this | ZipObject | ZipObject[] | null {
        if (arguments.length === 1) {
            if (isRegExp(name)) {
                return this.filter(relativePath => {
                    return !this.files[this.root + relativePath]?.dir && name.test(relativePath);
                });
            } else {
                const obj = this.files[this.root + name];
                if (obj && !obj.dir) {
                    return obj;
                } else {
                    return null;
                }
            }
        } else {
            // more than one argument : we have data !
            const fullName = this.root + (name as string);
            fileAdd(this, fullName, data as FileData, options);
        }
        return this;
    }

    /**
     * Add a directory to the zip file, or search.
     */
    folder(): JSZip;
    folder(search: RegExp): ZipObject[];
    folder(name: string): JSZip | null;
    folder(arg?: string | RegExp): JSZip | ZipObject[] | null {
        if (!arg) {
            return this;
        }

        if (isRegExp(arg)) {
            return this.filter((relativePath, file) => {
                return file.dir && arg.test(relativePath);
            });
        }

        // else, name is a new folder
        const name = this.root + arg;
        const newFolder = folderAdd(this, name);

        // Allow chaining by returning a new object with this folder as the root
        const ret = this.clone();
        ret.root = newFolder.name;
        return ret;
    }

    /**
     * Delete a file, or a directory and all sub-files, from the zip
     */
    remove(name: string): this {
        let fullName = this.root + name;
        let file = this.files[fullName];
        if (!file) {
            // Look for any folders
            if (fullName.slice(-1) !== '/') {
                fullName += '/';
            }
            file = this.files[fullName];
        }

        if (file && !file.dir) {
            // file
            delete this.files[fullName];
        } else {
            // maybe a folder, delete recursively
            const kids = this.filter(relativePath => {
                return relativePath.slice(0, fullName.length) === fullName;
            });
            for (let i = 0; i < kids.length; i++) {
                delete this.files[(kids[i] as ZipObject).name];
            }
        }

        return this;
    }

    /**
     * @deprecated This method has been removed in JSZip 3.0.
     */
    generate(_options?: unknown, _onUpdate?: unknown): never {
        throw new Error('This method has been removed in JSZip 3.0, please check the upgrade guide.');
    }

    /**
     * Generate the complete zip file as an internal stream.
     */
    generateInternalStream(options?: GenerateOptions): StreamHelper {
        let worker: GenericWorker;
        let opts: ResolvedGenerateOptions = {
            streamFiles: false,
            compression: 'STORE',
            compressionOptions: null,
            type: '',
            platform: 'DOS',
            comment: null,
            mimeType: 'application/zip',
            encodeFileName: utf8.utf8encode
        };
        try {
            opts = utils.extend<ResolvedGenerateOptions>(options ?? {}, {
                streamFiles: false,
                compression: 'STORE',
                compressionOptions: null,
                type: '',
                platform: 'DOS',
                comment: null,
                mimeType: 'application/zip',
                encodeFileName: utf8.utf8encode
            });

            opts.type = opts.type.toLowerCase();
            opts.compression = opts.compression.toUpperCase();

            // "binarystring" is preferred but the internals use "string".
            if (opts.type === 'binarystring') {
                opts.type = 'string';
            }

            if (!opts.type) {
                throw new Error('No output type specified.');
            }

            utils.checkSupport(opts.type);

            // accept nodejs `process.platform`
            if (
                opts.platform === 'darwin' ||
                opts.platform === 'freebsd' ||
                opts.platform === 'linux' ||
                opts.platform === 'sunos'
            ) {
                opts.platform = 'UNIX';
            }
            if (opts.platform === 'win32') {
                opts.platform = 'DOS';
            }

            const comment = opts.comment || this.comment || '';
            worker = generateWorker(this, opts, comment);
        } catch (e) {
            worker = new GenericWorker('error');
            worker.error(e instanceof Error ? e : new Error(String(e)));
        }
        return new StreamHelper(worker, opts.type || 'string', opts.mimeType);
    }

    /**
     * Generate the complete zip file asynchronously.
     */
    generateAsync<T extends OutputType>(
        options: GenerateOptions & {type: T},
        onUpdate?: OnUpdateCallback
    ): Promise<OutputByType[T]> {
        return this.generateInternalStream(options).accumulate(onUpdate) as unknown as Promise<
            OutputByType[T]
        >;
    }

    /**
     * Generate the complete zip file as a nodejs stream.
     */
    generateNodeStream(
        options?: GenerateOptions,
        onUpdate?: OnUpdateCallback
    ): NodejsStreamOutputAdapter {
        const opts: GenerateOptions = options || {};
        if (!opts.type) {
            opts.type = 'nodebuffer';
        }
        return this.generateInternalStream(opts).toNodejsStream(onUpdate);
    }

    /**
     * Load a zip file asynchronously.
     */
    loadAsync(content: InputData, options?: LoadOptions): Promise<JSZip> {
        return load.call(this, content, options);
    }

    /**
     * Load a zip file asynchronously (static convenience method).
     */
    static loadAsync(content: InputData, options?: LoadOptions): Promise<JSZip> {
        return new JSZip().loadAsync(content, options);
    }
}

JSZip.support = support;
JSZip.defaults = defaults;
JSZip.external = external;
