/**
 * The fingerprint of every core source file that can change an answer: everything the engine,
 * tile composition and the answer's shaping (`result/`) import, at any depth. A cache keys its
 * entries by it, and by the contract version (the answer's schema), so an answer cached by
 * older code, or in an older shape, is never read. `test/engine-version.test.ts` checks it
 * against the files and prints the new value when they change.
 */
export const ENGINE_VERSION = "7346551c68c08a5a";
