/**
 * The fingerprint of every source file that can change an answer (the engine, the model, the
 * query, the result, exact numbers, time, values and policies). A cache keys its entries by it,
 * so an answer cached by older code is never read. `test/engine-version.test.ts` checks it
 * against the files and prints the new value when they change.
 */
export const ENGINE_VERSION = "c29eb864b0ce4c2f";
