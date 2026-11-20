import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { base64url, fromBase64url } from "../src/cursor-seal";

/**
 * Laws of the URL-safe base64 every sealed text and MAC is written in: it is Node's own
 * `base64url` (RFC 4648 section 5, no padding) for bytes of every length (each remainder of a
 * 3-byte group, and sizes up to a megabyte), and reading it back gives the same bytes.
 */
const SIZES = [
	0,
	1,
	2,
	3,
	4,
	16,
	255,
	256,
	4095,
	0x8000 - 1,
	0x8000,
	0x8000 + 1,
	3 * 0x8000 + 2,
	1 << 20,
];

/** Bytes from a seeded generator: the same every run, every byte value present. */
function bytes(size: number, seed: number): Uint8Array {
	let state = seed >>> 0;
	return Uint8Array.from({ length: size }, () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state >>> 24;
	});
}

/** The way this replaced: one string per byte. */
const perByte = (b: Uint8Array) =>
	btoa(Array.from(b, (c) => String.fromCodePoint(c)).join(""))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/u, "");

/** The median of 7 timings of encoding these bytes, in milliseconds. */
function median(encode: (b: Uint8Array) => string, raw: Uint8Array): number {
	const times = Array.from({ length: 7 }, () => {
		const start = performance.now();
		encode(raw);
		return performance.now() - start;
	});
	return times.toSorted((a, b) => a - b)[3] ?? Number.NaN;
}

describe("base64url", () => {
	it("is Node's base64url, and reads back to the same bytes, at every size", () => {
		const cases = SIZES.map((size, i) => ({ size, raw: bytes(size, i + 1) }));
		expect(cases.map(({ size, raw }) => ({ size, text: base64url(raw) }))).toEqual(
			cases.map(({ size, raw }) => ({ size, text: Buffer.from(raw).toString("base64url") })),
		);
		expect(cases.map(({ size, raw }) => ({ size, back: fromBase64url(base64url(raw)) }))).toEqual(
			cases.map(({ size, raw }) => ({ size, back: raw })),
		);
	});

	it("builds no string per byte: a megabyte is at least 3 times as fast as doing so", () => {
		const raw = bytes(1 << 20, 7);
		expect(median(perByte, raw) / median(base64url, raw)).toBeGreaterThan(3);
	});
});
