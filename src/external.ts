/**
 * Let the user use/change some implementations.
 *
 * The modern runtime always has a native `Promise`; the mutable object is kept
 * for API compatibility so callers can still swap in their own implementation.
 */
export interface External {
    Promise: PromiseConstructor;
}

const external: External = {
    Promise: Promise
};

export default external;
