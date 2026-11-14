/**
 * The fingerprint of every source file that can change an answer: everything the engine and
 * tile composition import, at any depth. A cache keys its entries by it,
 * so an answer cached by older code is never read. `test/engine-version.test.ts` checks it
 * against the files and prints the new value when they change.
 */
export const ENGINE_VERSION = "2355dd7c57f8ba24";
