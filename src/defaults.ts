import type {FileOptions} from './types.ts';

/** Default options applied to every new file entry. */
export interface Defaults extends Required<Pick<FileOptions,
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
>> {}

const defaults: Defaults = {
    base64: false,
    binary: false,
    dir: false,
    createFolders: true,
    date: null,
    compression: null,
    compressionOptions: null,
    comment: null,
    unixPermissions: null,
    dosPermissions: null
};

export default defaults;
