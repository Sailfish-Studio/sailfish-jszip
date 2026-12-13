import support from './support.ts';
import * as base64 from './base64.ts';
import * as nodejsUtils from './nodejsUtils.ts';
import external from './external.ts';
import type {DataType, InputType, OutputType} from './types.ts';

/**
 * Convert a string that pass as a "binary string": it should represent a byte
 * array but may have > 255 char codes. Be sure to take only the first byte
 * and returns the byte array.
 */
function string2binary(str: string): number[] | Uint8Array {
    let result: number[] | Uint8Array;
    if (support.uint8array) {
        result = new Uint8Array(str.length);
    } else {
        result = new Array<number>(str.length);
    }
    return stringToArrayLike(str, result);
}

/**
 * Create a new blob with the given content and the given type.
 */
export function newBlob(part: string | ArrayBuffer, type: string): Blob {
    checkSupport('blob');

    try {
        // Blob constructor
        return new Blob([part], {
            type: type
        });
    } catch {
        throw new Error("Bug : can't construct the Blob.");
    }
}

/**
 * The identity function.
 */
export function identity<T>(input: T): T {
    return input;
}

type ArrayLikeData = number[] | Uint8Array | Buffer;
/** The result of a transform: an ArrayBuffer is only produced for output. */
export type TransformedData = DataType | ArrayBuffer;

function fromCharCodes(codes: ArrayLike<number>): string {
    return String.fromCharCode(...Array.from(codes));
}

/**
 * Fill in an array with a string.
 */
function stringToArrayLike<T extends ArrayLikeData>(str: string, array: T): T {
    for (let i = 0; i < str.length; ++i) {
        array[i] = str.charCodeAt(i) & 0xff;
    }
    return array;
}

/**
 * An helper for the function arrayLikeToString.
 * This contains static information and functions that
 * can be optimized by the browser JIT compiler.
 */
const arrayToStringHelper = {
    /**
     * Transform an array of int into a string, chunk by chunk.
     */
    stringifyByChunk(array: ArrayLikeData, type: InputType, chunk: number): string {
        const result: string[] = [];
        let k = 0;
        const len = array.length;
        // shortcut
        if (len <= chunk) {
            return fromCharCodes(array);
        }
        while (k < len) {
            if (type === 'array' || type === 'nodebuffer') {
                result.push(fromCharCodes((array as number[] | Buffer).slice(k, Math.min(k + chunk, len))));
            } else {
                result.push(fromCharCodes((array as Uint8Array).subarray(k, Math.min(k + chunk, len))));
            }
            k += chunk;
        }
        return result.join('');
    },
    /**
     * Call String.fromCharCode on every item in the array.
     * This is the naive implementation, which generate A LOT of intermediate string.
     * This should be used when everything else fail.
     */
    stringifyByChar(array: ArrayLikeData): string {
        let resultStr = '';
        for (let i = 0; i < array.length; i++) {
            resultStr += String.fromCharCode(array[i]!);
        }
        return resultStr;
    },
    applyCanBeUsed: {
        /**
         * true if the browser accepts to use String.fromCharCode on Uint8Array
         */
        uint8array: (() => {
            try {
                return support.uint8array && fromCharCodes(new Uint8Array(1)).length === 1;
            } catch {
                return false;
            }
        })(),
        /**
         * true if the browser accepts to use String.fromCharCode on nodejs Buffer.
         */
        nodebuffer: (() => {
            try {
                return support.nodebuffer && fromCharCodes(nodejsUtils.allocBuffer(1)).length === 1;
            } catch {
                return false;
            }
        })()
    }
};

/**
 * Transform an array-like object to a string.
 */
function arrayLikeToString(array: ArrayLikeData): string {
    // Performances notes :
    // --------------------
    // String.fromCharCode.apply(null, array) is the fastest, see
    // see http://jsperf.com/converting-a-uint8array-to-a-string/2
    // but the stack is limited (and we can get huge arrays !).
    let chunk = 65536;
    const type = getTypeOf(array);
    let canUseApply = true;
    if (type === 'uint8array') {
        canUseApply = arrayToStringHelper.applyCanBeUsed.uint8array;
    } else if (type === 'nodebuffer') {
        canUseApply = arrayToStringHelper.applyCanBeUsed.nodebuffer;
    }

    if (canUseApply && type) {
        while (chunk > 1) {
            try {
                return arrayToStringHelper.stringifyByChunk(array, type, chunk);
            } catch {
                chunk = Math.floor(chunk / 2);
            }
        }
    }

    // no apply or chunk error : slow and painful algorithm
    return arrayToStringHelper.stringifyByChar(array);
}

export const applyFromCharCode = arrayLikeToString;

/**
 * Copy the data from an array-like to an other array-like.
 */
function arrayLikeToArrayLike<T extends ArrayLikeData>(arrayFrom: ArrayLikeData, arrayTo: T): T {
    for (let i = 0; i < arrayFrom.length; i++) {
        (arrayTo as number[])[i] = arrayFrom[i]!;
    }
    return arrayTo;
}

type ConvertFunction = (input: never) => TransformedData;

// a matrix containing functions to transform everything into everything.
const transform: Record<string, Record<string, ConvertFunction>> = {};

// string to ?
transform.string = {
    string: identity as unknown as ConvertFunction,
    array: ((input: string) => stringToArrayLike(input, new Array<number>(input.length))) as unknown as ConvertFunction,
    arraybuffer: ((input: string) =>
        (stringToArrayLike(input, new Uint8Array(input.length)) as Uint8Array).buffer) as unknown as ConvertFunction,
    uint8array: ((input: string) => stringToArrayLike(input, new Uint8Array(input.length))) as unknown as ConvertFunction,
    nodebuffer: ((input: string) => stringToArrayLike(input, nodejsUtils.allocBuffer(input.length))) as unknown as ConvertFunction
};

// array to ?
transform.array = {
    string: ((input: number[]) => arrayLikeToString(input)) as unknown as ConvertFunction,
    array: identity as unknown as ConvertFunction,
    arraybuffer: ((input: number[]) => new Uint8Array(input).buffer) as unknown as ConvertFunction,
    uint8array: ((input: number[]) => new Uint8Array(input)) as unknown as ConvertFunction,
    nodebuffer: ((input: number[]) => nodejsUtils.newBufferFrom(input)) as unknown as ConvertFunction
};

// arraybuffer to ?
transform.arraybuffer = {
    string: ((input: ArrayBuffer) => arrayLikeToString(new Uint8Array(input))) as unknown as ConvertFunction,
    array: ((input: ArrayBuffer) =>
        arrayLikeToArrayLike(new Uint8Array(input), new Array<number>(input.byteLength))) as unknown as ConvertFunction,
    arraybuffer: identity as unknown as ConvertFunction,
    uint8array: ((input: ArrayBuffer) => new Uint8Array(input)) as unknown as ConvertFunction,
    nodebuffer: ((input: ArrayBuffer) => nodejsUtils.newBufferFrom(new Uint8Array(input))) as unknown as ConvertFunction
};

// uint8array to ?
transform.uint8array = {
    string: ((input: Uint8Array) => arrayLikeToString(input)) as unknown as ConvertFunction,
    array: ((input: Uint8Array) => arrayLikeToArrayLike(input, new Array<number>(input.length))) as unknown as ConvertFunction,
    arraybuffer: ((input: Uint8Array) => input.buffer) as unknown as ConvertFunction,
    uint8array: identity as unknown as ConvertFunction,
    nodebuffer: ((input: Uint8Array) => nodejsUtils.newBufferFrom(input)) as unknown as ConvertFunction
};

// nodebuffer to ?
transform.nodebuffer = {
    string: ((input: Buffer) => arrayLikeToString(input)) as unknown as ConvertFunction,
    array: ((input: Buffer) => arrayLikeToArrayLike(input, new Array<number>(input.length))) as unknown as ConvertFunction,
    arraybuffer: ((input: Buffer) => input.buffer) as unknown as ConvertFunction,
    uint8array: ((input: Buffer) =>
        // Strictly speaking, Buffer is already Uint8Array, but we should still
        // convert to a "clean" Uint8Array.
        new Uint8Array(input.buffer, input.byteOffset, input.byteLength)) as unknown as ConvertFunction,
    nodebuffer: identity as unknown as ConvertFunction
};

/**
 * The concrete JavaScript type produced by each supported output type.
 */
export interface TransformedByOutputType {
    string: string;
    array: number[];
    uint8array: Uint8Array;
    arraybuffer: ArrayBuffer;
    nodebuffer: Buffer;
}

/**
 * Transform an input into any type.
 * The supported output type are : string, array, uint8array, arraybuffer, nodebuffer.
 * If no output type is specified, the unmodified input will be returned.
 */
export function transformTo<T extends OutputType>(outputType: T, input: DataType | ArrayBuffer | null | undefined): TransformedByOutputType[T];
export function transformTo(outputType: string, input: DataType | ArrayBuffer | null | undefined): TransformedData;
export function transformTo(outputType: string, input: DataType | ArrayBuffer | null | undefined): TransformedData {
    if (!input) {
        // undefined, null, etc
        // an empty string won't harm.
        input = '';
    }
    if (!outputType) {
        return input;
    }
    checkSupport(outputType);
    const inputType = getTypeOf(input);
    if (!inputType) {
        throw new Error('Unknown input type');
    }
    const convert = transform[inputType]?.[outputType];
    if (!convert) {
        throw new Error(`Can't transform ${inputType} to ${outputType}`);
    }
    return convert(input as never);
}

/**
 * Resolve all relative path components, "." and "..", in a path. If these relative components
 * traverse above the root then the resulting path will only contain the final path component.
 *
 * All empty components, e.g. "//", are removed.
 */
export function resolve(path: string): string {
    const parts = path.split('/');
    const result: string[] = [];
    for (let index = 0; index < parts.length; index++) {
        const part = parts[index] ?? '';
        // Allow the first and last component to be empty for trailing slashes.
        if (part === '.' || (part === '' && index !== 0 && index !== parts.length - 1)) {
            continue;
        } else if (part === '..') {
            result.pop();
        } else {
            result.push(part);
        }
    }
    return result.join('/');
}

/**
 * Return the type of the input.
 * The type will be in a format valid for JSZip.utils.transformTo : string, array, uint8array, arraybuffer.
 */
export function getTypeOf(input: unknown): InputType | undefined {
    if (typeof input === 'string') {
        return 'string';
    }
    if (Array.isArray(input)) {
        return 'array';
    }
    if (support.nodebuffer && nodejsUtils.isBuffer(input)) {
        return 'nodebuffer';
    }
    if (support.uint8array && input instanceof Uint8Array) {
        return 'uint8array';
    }
    if (support.arraybuffer && input instanceof ArrayBuffer) {
        return 'arraybuffer';
    }
    return undefined;
}

/**
 * Throw an exception if the type is not supported.
 */
export function checkSupport(type: string): void {
    const supported = support[type.toLowerCase()];
    if (!supported) {
        throw new Error(type + ' is not supported by this platform');
    }
}

export const MAX_VALUE_16BITS = 65535;
export const MAX_VALUE_32BITS = -1; // well, "\xFF\xFF\xFF\xFF" is parsed as -1

/**
 * Prettify a string read as binary.
 */
export function pretty(str: string): string {
    let res = '';
    for (let i = 0; i < (str || '').length; i++) {
        const code = str.charCodeAt(i);
        res += '\\x' + (code < 16 ? '0' : '') + code.toString(16).toUpperCase();
    }
    return res;
}

const scheduleImmediate: (callback: () => void) => void =
    typeof globalThis.setImmediate === 'function'
        ? callback => {
              globalThis.setImmediate(callback);
          }
        : callback => {
              queueMicrotask(callback);
          };

/**
 * Defer the call of a function.
 */
export function delay<A extends unknown[]>(
    callback: (...args: A) => void,
    args?: A,
    self?: unknown
): void {
    scheduleImmediate(() => {
        callback.apply(self ?? null, args ?? ([] as unknown as A));
    });
}

/**
 * Merge the objects passed as parameters into a new one.
 * The first defined value for a key wins.
 */
export function extend<T extends object>(...objects: Array<object | null | undefined>): T {
    const result: Record<string, unknown> = {};
    for (const obj of objects) {
        if (!obj) {
            continue;
        }
        for (const attr in obj) {
            if (
                Object.prototype.hasOwnProperty.call(obj, attr) &&
                typeof result[attr] === 'undefined'
            ) {
                result[attr] = (obj as Record<string, unknown>)[attr];
            }
        }
    }
    return result as T;
}

/**
 * Transform arbitrary content into a Promise.
 */
export function prepareContent(
    name: string,
    inputData: unknown,
    isBinary: boolean,
    isOptimizedBinaryString: boolean | undefined,
    isBase64: boolean
): Promise<DataType> {
    // if inputData is already a promise, this flatten it.
    const promise = external.Promise.resolve(inputData).then((data: unknown) => {
        const isBlob =
            support.blob &&
            (data instanceof Blob ||
                ['[object File]', '[object Blob]'].indexOf(Object.prototype.toString.call(data)) !== -1);

        if (isBlob && typeof FileReader !== 'undefined') {
            return new external.Promise<DataType | ArrayBuffer>((resolve, reject) => {
                const reader = new FileReader();

                reader.onload = (e: ProgressEvent<FileReader>) => {
                    resolve(e.target?.result as ArrayBuffer);
                };
                reader.onerror = () => {
                    reject(reader.error ?? new Error('Unable to read blob'));
                };
                reader.readAsArrayBuffer(data as Blob);
            });
        } else if (isBlob && typeof (data as Blob).arrayBuffer === 'function') {
            // Node.js supports Blob but not FileReader
            return (data as Blob).arrayBuffer();
        } else {
            return data;
        }
    });

    return promise.then((data: unknown) => {
        const dataType = getTypeOf(data);

        if (!dataType) {
            return external.Promise.reject(
                new Error(
                    "Can't read the data of '" +
                        name +
                        "'. Is it " +
                        'in a supported JavaScript type (String, Blob, ArrayBuffer, etc) ?'
                )
            ) as Promise<DataType>;
        }
        // special case : it's way easier to work with Uint8Array than with ArrayBuffer
        let result: DataType;
        if (dataType === 'arraybuffer') {
            result = transformTo('uint8array', data as ArrayBuffer);
        } else {
            result = data as DataType;
        }
        if (dataType === 'string') {
            if (isBase64) {
                result = base64.decode(result as string);
            } else if (isBinary) {
                // optimizedBinaryString === true means that the file has already been filtered with a 0xFF mask
                if (isOptimizedBinaryString !== true) {
                    // this is a string, not in a base64 format.
                    // Be sure that this is a correct "binary string"
                    result = string2binary(result as string) as DataType;
                }
            }
        }
        return result;
    });
}
