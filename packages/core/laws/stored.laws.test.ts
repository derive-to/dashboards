import { Big } from "big.js";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OPERAND_LIMIT, readExact } from "../src/exact/stored";
import type { StoredValue, WireQuery } from "../src/index";
import { readTime } from "../src/time/stored";
import { Temporal } from "../src/time/temporal";
import { INSTANTS } from "../src/time/text-time";
import { customAnswer } from "./custom-engine";

// The one reader of every stored shape a source gives (`time/stored.ts`, `exact/stored.ts`):
// text, a number, a `bigint`, a `Date`. Each reads as the standard library reads it, or is
// unread with a reason; none is ever a silent null. Checked over the whole documented range.

const UTC = { timezone: "UTC" } as const;
const instant = fc.bigInt({ min: INSTANTS.from, max: INSTANTS.to - 1n });
const readAt = (raw: StoredValue, storage: Parameters<typeof readTime>[0]) =>
	readTime(storage, raw, UTC);

describe("a stored time value", () => {
	it("reads every form of an instant as the calendar library reads it, years 1 to 9999", () => {
		fc.assert(
			fc.property(instant, (t) => {
				const library = Temporal.Instant.fromEpochNanoseconds(t * 1000n);
				const text = library.toString({ fractionalSecondDigits: 6 });
				const forms: StoredValue[] = [
					text,
					text.replace("T", " ").replace("Z", "+00"),
					text.replace("T", "t").replace("Z", "z"),
					text.replace("Z", "999Z"),
				];
				return forms.every((raw) => {
					const read = readAt(raw, "text_parseable");
					return "value" in read && read.value === t;
				});
			}),
			{ numRuns: 5000 },
		);
	});

	it("reads a Date (node-postgres's timestamptz) as its instant, to the millisecond", () => {
		fc.assert(
			fc.property(fc.integer({ min: -62_135_596_800_000, max: 253_402_300_799_999 }), (ms) => {
				const read = readAt(new Date(ms), "timestamptz");
				return "value" in read && read.value === BigInt(ms) * 1000n;
			}),
		);
	});

	it("reads epoch seconds and milliseconds exactly from a number, a bigint or digit text", () => {
		fc.assert(
			fc.property(fc.bigInt({ min: -62_135_596_800n, max: 253_402_300_799n }), (s) => {
				const forms: StoredValue[] = [s, String(s), Number(s)];
				const ms: StoredValue[] = [s * 1000n, String(s * 1000n), Number(s * 1000n)];
				const is = (r: ReturnType<typeof readTime>) => "value" in r && r.value === s * 1_000_000n;
				return (
					forms.every((raw) => is(readAt(raw, "epoch_s"))) &&
					ms.every((raw) => is(readAt(raw, "epoch_ms")))
				);
			}),
		);
	});

	it("reads a fractional epoch as the decimal library does: its digits to the microsecond, half away from zero", () => {
		const HALF_AWAY = 1;
		const halves = [5e-7, -5e-7, 1.5e-6, -1.5e-6, 1.2345675, -1.2345675, 1.5005, -1.5005];
		const floats = fc.oneof(
			fc.double({ min: -62_135_596_800, max: 253_402_300_799, noNaN: true }),
			fc.constantFrom(...halves),
		);
		fc.assert(
			fc.property(floats, (v) =>
				[
					["epoch_s", 6],
					["epoch_ms", 3],
				].every(([storage, places]) => {
					const library = new Big(v).times(new Big(10).pow(Number(places))).round(0, HALF_AWAY);
					const read = readAt(v, storage as "epoch_s" | "epoch_ms");
					return "value" in read && read.value === BigInt(library.toFixed(0));
				}),
			),
		);
	});

	it("is unread, with a reason, when it is no instant of its storage; null only when null", () => {
		const unread: [StoredValue, Parameters<typeof readTime>[0]][] = [
			["not a time", "text_parseable"],
			["2026-11-20 10:00:00", "text_parseable"],
			["2026-11-20 10:00:00+0530", "text_parseable"],
			["0001-01-01T00:00:00+05:00", "text_parseable"],
			["9999-12-31T23:00:00-05:00", "timestamptz"],
			[new Date(Number.NaN), "timestamptz"],
			[new Date(0), "date"],
			[new Date(0), { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "exclude" } }],
			["2026-02-30", "date"],
			[Number.NaN, "epoch_ms"],
			[Number.POSITIVE_INFINITY, "epoch_s"],
			["12.5", "epoch_s"],
			[10n ** 20n, "epoch_s"],
			[true, "text_parseable"],
			[42, "timestamptz"],
		];
		expect(unread.filter(([raw, storage]) => !("unread" in readAt(raw, storage)))).toEqual([]);
		expect(readAt(null, "text_parseable")).toEqual({ value: null });
	});
});

describe("a stored exact value", () => {
	const scales = fc.integer({ min: 0, max: 12 });
	const units = fc.bigInt({ min: -(10n ** 40n), max: 10n ** 40n });

	/** The library's reading, as the reader must give it: unread at or past the operand bound. */
	const expected = (minor: bigint) =>
		(minor < 0n ? -minor : minor) < OPERAND_LIMIT ? { value: minor } : "unread";
	const got = (read: ReturnType<typeof readExact>) => ("unread" in read ? "unread" : read);

	it("reads a bigint exactly below the operand bound the proof assumes, and leaves the rest unread", () => {
		fc.assert(
			fc.property(units, scales, (v, scale) => {
				const minor = readExact(v, "minor_units", scale);
				const decimal = readExact(v, "decimal", scale);
				const library = BigInt(new Big(v.toString()).times(new Big(10).pow(scale)).toFixed(0));
				expect([got(minor), got(decimal)]).toEqual([expected(v), expected(library)]);
			}),
		);
		const most = 10n ** 38n - 1n;
		expect(readExact(most, "minor_units", 2)).toEqual({ value: most });
		expect(readExact(`-${"9".repeat(38)}`, "minor_units", 2)).toEqual({ value: -most });
		expect(got(readExact(most + 1n, "minor_units", 2))).toBe("unread");
		expect(got(readExact(`1${"0".repeat(36)}`, "decimal", 2))).toBe("unread");
	});

	it("reads a float in a decimal column as the decimal library reads it, at any scale that holds its digits, below the bound", () => {
		const floats = fc.oneof(
			fc.double({ noNaN: true, noDefaultInfinity: true }),
			fc.constantFrom(1e-7, -2.5e-9, 1e21, 1.25e22, 5e-324, 0.1, -0),
		);
		fc.assert(
			fc.property(floats, fc.integer({ min: 0, max: 3 }), (v, more) => {
				const plain = new Big(v).toFixed();
				const scale = (plain.split(".")[1]?.length ?? 0) + more;
				const library = BigInt(new Big(v).times(new Big(10).pow(scale)).toFixed(0));
				expect(got(readExact(v, "decimal", scale))).toEqual(expected(library));
			}),
		);
		expect(readExact(1e-7, "decimal", 7)).toEqual({ value: 1n });
		expect(readExact(1e21, "decimal", 0)).toEqual({ value: 10n ** 21n });
	});

	it("is unread, with a reason, when it is no value of its storage; null only when null", () => {
		const unread: [StoredValue, "decimal" | "minor_units"][] = [
			["abc", "decimal"],
			["abc", "minor_units"],
			[Number.NaN, "decimal"],
			[Number.NaN, "minor_units"],
			[Number.POSITIVE_INFINITY, "decimal"],
			[1.5, "minor_units"],
			["1.005", "decimal"],
			[true, "decimal"],
			[new Date(0), "minor_units"],
		];
		expect(unread.filter(([raw, stored]) => !("unread" in readExact(raw, stored, 2)))).toEqual([]);
		expect(readExact(null, "decimal", 2)).toEqual({ value: null });
	});
});

describe("the reference memory source", () => {
	// A host's rows as drivers give them: the same two orders, three ways.
	const stamp = (h: number) => new Date(Date.UTC(2026, 10, 20, h));
	const forms = {
		text: (h: number) => stamp(h).toISOString(),
		date: (h: number) => stamp(h),
		postgres: (h: number) => stamp(h).toISOString().replace("T", " ").replace(".000Z", "+00"),
	};
	const model = {
		version: 1,
		sources: {
			orders: {
				table: "orders",
				in: "main",
				key: ["id"],
				policy: "all",
				measures: {
					revenue: {
						kind: "sum",
						of: "amount",
						numeric: { stored: "minor_units", scale: 2 },
						merge: "sum",
					},
				},
				dimensions: { at: { kind: "time", column: "at", storage: "timestamptz" } },
			},
		},
	} as const;
	const query: WireQuery = {
		kind: "aggregate",
		source: "orders",
		measures: [{ id: "m1", measure: "orders.revenue" }],
		time: { dimension: "orders.at", grain: "day", range: { from: "2026-11-20", to: "2026-11-21" } },
	};
	const run = (rows: Record<string, StoredValue>[]) =>
		customAnswer({
			model,
			data: { orders: rows as never },
			query,
			principal: { channel: "user", viewer: { id: "u1" } },
			now: new Date(Date.UTC(2026, 10, 21)),
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		});

	it.each(Object.entries(forms))(
		"reads a %s instant and a bigint amount, none dropped",
		async (_n, at) => {
			const answer = await run([
				{ id: 1, at: at(5), amount: 1000n },
				{ id: 2, at: at(10), amount: 2500 },
			]);
			expect(answer).toEqual({ rows: [["2026-11-20", { t: "decimal", v: "35.00" }]] });
		},
	);

	it("refuses a NaN amount, as the oracle and Postgres do", async () => {
		const decimal = {
			...model,
			sources: {
				orders: {
					...model.sources.orders,
					measures: {
						revenue: {
							kind: "sum",
							of: "amount",
							numeric: { stored: "decimal", scale: 2 },
							merge: "sum",
						},
					},
				},
			},
		} as const;
		const answer = await customAnswer({
			model: decimal,
			data: { orders: [{ id: 1, at: forms.text(5), amount: Number.NaN }] },
			query,
			principal: { channel: "user", viewer: { id: "u1" } },
			now: new Date(Date.UTC(2026, 10, 21)),
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		});
		expect(answer).toEqual({ error: "NUMERIC_STORAGE" });
	});

	it("counts an amount that is no value of its storage, naming the column", async () => {
		const answer = await run([
			{ id: 1, at: forms.date(5), amount: "abc" },
			{ id: 2, at: forms.date(10), amount: 2500 },
		]);
		expect(answer).toEqual({
			rows: [["2026-11-20", { t: "decimal", v: "25.00" }]],
			unread: [{ source: "orders", column: "amount", count: 1 }],
		});
	});
});
