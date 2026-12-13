/**
 * Node.js-specific helpers. Every access to `Buffer` is guarded by `isNode`
 * checks so that the browser build of the package does not require a Buffer
 * polyfill.
 */

export const isNode = typeof Buffer !== 'undefined';

/**
 * Create a new Node.js Buffer from existing content.
 */
export function newBufferFrom(
    data: string | number[] | Uint8Array | ArrayBuffer,
    encoding?: BufferEncoding
): Buffer {
    if (typeof data === 'string') {
        return Buffer.from(data, encoding);
    }
    if (data instanceof ArrayBuffer) {
        return Buffer.from(new Uint8Array(data));
    }
    return Buffer.from(data);
}

/**
 * Create a new Node.js Buffer with the specified size.
 */
export function allocBuffer(size: number): Buffer {
    return Buffer.alloc(size);
}

/**
 * Find out if an object is a Buffer.
 */
export function isBuffer(b: unknown): b is Buffer {
    return Buffer.isBuffer(b);
}

/**
 * Find out if an object looks like a readable stream.
 */
export function isStream(obj: unknown): obj is NodeJS.ReadableStream {
    if (!obj || typeof obj !== 'object') {
        return false;
    }
    const candidate = obj as {on?: unknown; pause?: unknown; resume?: unknown};
    return (
        typeof candidate.on === 'function' &&
        typeof candidate.pause === 'function' &&
        typeof candidate.resume === 'function'
    );
}
