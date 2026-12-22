import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel, formatTextTime, type Grain, type WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { Temporal } from "../src/time/temporal";
import { at, calendarIn, ZONES } from "./time-setup";

/** Events at random instants, dense around clock changes in every test zone. */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		ev: {
			table: "ev",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { at: { kind: "time", column: "at", storage: "timestamptz" } },
		},
	},
});

/** Changes the laws found: St John's set its clocks back two hours at 00:01 local, 30 Oct 1988. */
const FOUND = [594_178_260_000_000n];

const changes = [
	...FOUND,
	...ZONES.flatMap((zone) => {
		const year = Temporal.ZonedDateTime.from({ year: 2026, month: 1, day: 1, timeZone: zone });
		const first = year.getTimeZoneTransition("next");
		const second = first?.getTimeZoneTransition("next");
		return [first, second].flatMap((t) =>
			t === null || t === undefined ? [] : [t.epochNanoseconds / 1000n],
		);
	}),
];
const HOUR = 3_600_000_000n;
const instants = fc.sample(
	fc.oneof(
		fc.bigInt({ min: at("2025-12-01T00:00:00Z"), max: at("2027-02-01T00:00:00Z") }),
		fc.constantFrom(...changes).chain((c) => fc.bigInt({ min: c - 3n * HOUR, max: c + 3n * HOUR })),
	),
	{ numRuns: 600, seed: 7 },
);
const data = { ev: instants.map((t, i) => ({ id: `e${i}`, org_id: "o1", at: formatTextTime(t) })) };

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, data);
});
afterAll(() => db.close());

const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };

describe("Postgres buckets time as the oracle does", () => {
	it("in every test zone and grain, across clock changes", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...ZONES),
				fc.constantFrom<Grain>("minute", "hour", "day", "week", "month", "quarter"),
				fc.constantFrom(...changes),
				async (zone, grain, change) => {
					const width = grain === "minute" || grain === "hour" ? 12n * HOUR : 400n * 24n * HOUR;
					const range = {
						from: formatTextTime(change - width / 2n),
						to: formatTextTime(change + width / 2n),
					};
					const query: WireQuery = {
						kind: "aggregate",
						source: "ev",
						measures: [{ id: "m1", measure: "ev.count" }],
						time: { dimension: "ev.at", grain, range },
						fill: "zero",
					};
					const input = {
						model,
						data,
						query,
						principal,
						now: new Date(Number(change / 1000n)),
						calendar: calendarIn(zone, 0, 4),
					};
					const { columns: _columns, ...expected } = evaluate(input);
					expect((await runQuery(input, session(db))).answer).toEqual(expected);
				},
			),
			{ numRuns: 120 },
		);
	}, 120_000);
});
