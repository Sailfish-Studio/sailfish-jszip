import type {DataType} from '../types.ts';
import {DataReader} from './DataReader.ts';

export class Uint8ArrayReader extends DataReader<Uint8Array> {
    override byteAt(i: number): number {
        return this.data[this.zero + i] as number;
    }

    override lastIndexOfSignature(sig: string): number {
        const sig0 = sig.charCodeAt(0),
            sig1 = sig.charCodeAt(1),
            sig2 = sig.charCodeAt(2),
            sig3 = sig.charCodeAt(3);
        for (let i = this.length - 4; i >= 0; --i) {
            if (
                this.data[i] === sig0 &&
                this.data[i + 1] === sig1 &&
                this.data[i + 2] === sig2 &&
                this.data[i + 3] === sig3
            ) {
                return i - this.zero;
            }
        }

        return -1;
    }

    override readAndCheckSignature(sig: string): boolean {
        const sig0 = sig.charCodeAt(0),
            sig1 = sig.charCodeAt(1),
            sig2 = sig.charCodeAt(2),
            sig3 = sig.charCodeAt(3),
            data = this.readData(4) as Uint8Array;
        return sig0 === data[0] && sig1 === data[1] && sig2 === data[2] && sig3 === data[3];
    }

    override readData(size: number): DataType {
        this.checkOffset(size);
        if (size === 0) {
            // in IE10, when using subarray(idx, idx), we get the array [0x00] instead of [].
            return new Uint8Array(0);
        }
        const result = this.data.subarray(this.zero + this.index, this.zero + this.index + size);
        this.index += size;
        return result;
    }
}
