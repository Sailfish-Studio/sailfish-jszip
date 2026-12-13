import {JSZip} from './jszip.ts';

export {JSZip};
export type {GenerateOptions} from './jszip.ts';
export type {
    Compression,
    CompressionOptions,
    DataType,
    FileOptions,
    InputData,
    JSZipMetadata,
    LoadOptions,
    OnUpdateCallback,
    OutputByType,
    OutputType
} from './types.ts';

/** The classic JSZip default export: `import JSZip from '@sailfish/jszip'`. */
export default JSZip;
