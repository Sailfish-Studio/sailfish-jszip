import support from '../support.ts';
import * as utils from '../utils.ts';
import type {DataType} from '../types.ts';
import {ArrayReader} from './ArrayReader.ts';
import type {DataReader} from './DataReader.ts';
import {NodeBufferReader} from './NodeBufferReader.ts';
import {StringReader} from './StringReader.ts';
import {Uint8ArrayReader} from './Uint8ArrayReader.ts';

/**
 * Create a reader adapted to the data.
 */
export default function readerFor(data: DataType): DataReader {
    const type = utils.getTypeOf(data);
    if (!type) {
        throw new Error('Unknown data type');
    }
    utils.checkSupport(type);
    if (type === 'string' && !support.uint8array) {
        return new StringReader(data as string);
    }
    if (type === 'nodebuffer') {
        return new NodeBufferReader(data as Buffer);
    }
    if (support.uint8array) {
        return new Uint8ArrayReader(utils.transformTo('uint8array', data) as Uint8Array);
    }
    return new ArrayReader(utils.transformTo('array', data) as number[]);
}
