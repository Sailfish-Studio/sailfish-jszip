import type {DataType} from '../types.ts';
import {Uint8ArrayReader} from './Uint8ArrayReader.ts';

export class NodeBufferReader extends Uint8ArrayReader {
    declare data: Buffer;

    constructor(data: Buffer) {
        super(data);
    }

    override readData(size: number): DataType {
        this.checkOffset(size);
        const result = this.data.subarray(this.zero + this.index, this.zero + this.index + size);
        this.index += size;
        return result;
    }
}
