import type { Exact } from "./decimal";

/**
 * An encoding of exact numbers whose byte order is numeric order, at any size. A database
 * with no big integers can sort, rank and compare these bytes directly.
 *
 * Layout: one sign byte (0 negative, 1 zero, 2 positive), a two-byte length of the
 * magnitude, then the magnitude big-endian with no leading zero byte. For a negative number
 * the length and magnitude bytes are complemented, so a larger magnitude sorts first.
 */
const NEGATIVE = 0;
const ZERO = 1;
const POSITIVE = 2;

function magnitudeBytes(magnitude: bigint): number[] {
	const hex = magnitude.toString(16);
	const even = hex.length % 2 === 0 ? hex : `0${hex}`;
	return Array.from({ length: even.length / 2 }, (_, i) =>
		Number.parseInt(even.slice(i * 2, i * 2 + 2), 16),
	);
}

export function encodeOrdered(value: Exact): Uint8Array {
	if (value === 0n) return Uint8Array.of(ZERO);
	const negative = value < 0n;
	const magnitude = magnitudeBytes(negative ? -value : value);
	const body = [magnitude.length >> 8, magnitude.length & 0xff, ...magnitude];
	const flip = (byte: number) => (negative ? 0xff - byte : byte);
	return Uint8Array.of(negative ? NEGATIVE : POSITIVE, ...body.map((byte) => flip(byte)));
}

export function decodeOrdered(bytes: Uint8Array): Exact {
	const sign = bytes[0];
	if (sign === ZERO || sign === undefined) return 0n;
	const negative = sign === NEGATIVE;
	const digits = Array.from(bytes.slice(3), (byte) => (negative ? 0xff - byte : byte));
	const hex = digits.map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const magnitude = BigInt(`0x${hex}`);
	return negative ? -magnitude : magnitude;
}

/** Plain byte-by-byte comparison, the way a database compares blobs. */
export function compareBytes(a: Uint8Array, b: Uint8Array): number {
	const shared = Math.min(a.length, b.length);
	for (let i = 0; i < shared; i++) {
		const difference = (a[i] ?? 0) - (b[i] ?? 0);
		if (difference !== 0) return difference;
	}
	return a.length - b.length;
}
