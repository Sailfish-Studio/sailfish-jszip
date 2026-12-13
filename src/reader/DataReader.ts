import * as utils from '../utils.ts';
import type {DataType, InputType} from '../types.ts';

export type ReaderData = string | number[] | Uint8Array;

/**
 * Base class for the different readers. A reader exposes a cursor over binary
 * data of a given type.
 */
export abstract class DataReader<D extends ReaderData = ReaderData> {
    data: D;
    length: number;
    index: number;
    zero: number;

    constructor(data: D) {
        this.data = data; // type : see implementation
        this.length = data.length;
        this.index = 0;
        this.zero = 0;
    }

    /**
     * Check that the offset will not go too far.
     */
    checkOffset(offset: number): void {
        this.checkIndex(this.index + offset);
    }

    /**
     * Check that the specified index will not be too far.
     */
    checkIndex(newIndex: number): void {
        if (this.length < this.zero + newIndex || newIndex < 0) {
            throw new Error(
                'End of data reached (data length = ' +
                    this.length +
                    ', asked index = ' +
                    newIndex +
                    '). Corrupted zip ?'
            );
        }
    }

    /**
     * Change the index.
     */
    setIndex(newIndex: number): void {
        this.checkIndex(newIndex);
        this.index = newIndex;
    }

    /**
     * Skip the next n bytes.
     */
    skip(n: number): void {
        this.setIndex(this.index + n);
    }

    /**
     * Get the byte at the specified index.
     */
    abstract byteAt(i: number): number;

    /**
     * Get the next number with a given byte size.
     */
    readInt(size: number): number {
        let result = 0;
        this.checkOffset(size);
        for (let i = this.index + size - 1; i >= this.index; i--) {
            result = (result << 8) + this.byteAt(i);
        }
        this.index += size;
        return result;
    }

    /**
     * Get the next string with a given byte size.
     */
    readString(size: number): string {
        return utils.transformTo('string', this.readData(size) as DataType) as string;
    }

    /**
     * Get raw data without conversion, <size> bytes.
     */
    abstract readData(size: number): DataType;

    /**
     * Find the last occurrence of a zip signature (4 bytes).
     */
    abstract lastIndexOfSignature(sig: string): number;

    /**
     * Read the signature (4 bytes) at the current position and compare it with sig.
     */
    abstract readAndCheckSignature(sig: string): boolean;

    /**
     * Get the next date.
     */
    readDate(): Date {
        const dostime = this.readInt(4);
        return new Date(
            Date.UTC(
                ((dostime >> 25) & 0x7f) + 1980, // year
                ((dostime >> 21) & 0x0f) - 1, // month
                (dostime >> 16) & 0x1f, // day
                (dostime >> 11) & 0x1f, // hour
                (dostime >> 5) & 0x3f, // minute
                (dostime & 0x1f) << 1 // second
            )
        );
    }
}

/** The type of data a reader can be built from. */
export type ReaderInputType = Exclude<InputType, 'arraybuffer'>;
