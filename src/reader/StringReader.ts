import type {DataType} from '../types.ts';
import {DataReader} from './DataReader.ts';

export class StringReader extends DataReader<string> {
    override byteAt(i: number): number {
        return this.data.charCodeAt(this.zero + i);
    }

    override lastIndexOfSignature(sig: string): number {
        return this.data.lastIndexOf(sig) - this.zero;
    }

    override readAndCheckSignature(sig: string): boolean {
        const data = this.readData(4);
        return sig === data;
    }

    override readData(size: number): DataType {
        this.checkOffset(size);
        // this will work because the constructor applied the "& 0xff" mask.
        const result = this.data.slice(this.zero + this.index, this.zero + this.index + size);
        this.index += size;
        return result;
    }
}
