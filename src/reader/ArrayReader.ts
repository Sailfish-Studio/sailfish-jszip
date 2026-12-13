import type {DataType} from '../types.ts';
import {DataReader} from './DataReader.ts';

export class ArrayReader extends DataReader<number[]> {
    constructor(data: number[]) {
        super(data);
        for (let i = 0; i < this.data.length; i++) {
            this.data[i] = this.data[i]! & 0xff;
        }
    }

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
            data = this.readData(4) as number[];
        return sig0 === data[0] && sig1 === data[1] && sig2 === data[2] && sig3 === data[3];
    }

    override readData(size: number): number[] {
        this.checkOffset(size);
        if (size === 0) {
            return [];
        }
        const result = this.data.slice(this.zero + this.index, this.zero + this.index + size);
        this.index += size;
        return result;
    }
}
