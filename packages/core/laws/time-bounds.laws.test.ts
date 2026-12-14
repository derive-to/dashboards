import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { zoneModel } from "../conformance/zone-fixture";
import { sqlTimeBounds } from "../src/engine/index";
import { defineModel, type NaiveRule, type TimeStorage } from "../src/index";
import { at, calendarIn } from "./time-setup";

const db = new PGlite();
const rule: NaiveRule = {
	zone: "Pacific/Apia",
	ambiguous: "earlier",
	nonexistent: "shift_forward",
};
const time = (column: string, storage: TimeStorage) => ({ kind: "time" as const, column, storage });
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		ev: {
			table: "events",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org" } },
			policy: { rules: [{ allow: { column: "owner", op: "equals", viewer: "id" } }] },
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				team: { kind: "string", column: "team", collation: "binary" },
				date: time("day", "date"),
				instant: time("stamp", "timestamptz"),
				wall: time("wall", { timestamp: rule }),
				gap: time("wall", { timestamp: { ...rule, nonexistent: "exclude" } }),
				text: time("iso", "text_parseable"),
				seconds: time("seconds", "epoch_s"),
			},
		},
	},
});

function request(dimension: string, id = "a") {
	return {
		model,
		principal: { channel: "user" as const, viewer: { id, tenant: { org: "one" } } },
		source: "ev",
		dimension: `ev.${dimension}`,
		now: new Date(0),
		calendar: calendarIn("America/Los_Angeles"),
	};
}
const read = session(db);
beforeAll(async () => {
	await db.exec(`CREATE TABLE events (id int PRIMARY KEY, org text, owner text, team text, day date, stamp timestamptz, wall timestamp, iso text, seconds double precision);
 INSERT INTO events VALUES
 (1,'one','a','red','2026-03-08','2300-06-15 12:00:00.000001Z','2011-12-30 20:00','2026-03-09 00:00:00+02',-0.0000005),
 (2,'one','a','blue','2026-03-09','2300-06-15 12:00:00.000002Z','2011-12-31 05:00','2026-03-08 23:00:00Z',0.0000005),
 (3,'one','a','red',NULL,NULL,NULL,NULL,NULL),
 (4,'two','a','red','infinity','infinity','infinity','bad','NaN'),
 (5,'one','b','red','-infinity','-infinity','-infinity','bad','NaN'),
 (6,'one','b','blue','2026-03-09','2026-03-09','2026-03-09','2026-03-09 00:00:00Z',0),
 (7,'one','c','red','infinity','infinity','infinity','0001-01-01 00:00:00+01','Infinity'),
 (8,'one','d','red',NULL,NULL,NULL,NULL,NULL)`);
});
afterAll(() => db.close());

it.each([
	["date", "2026-03-08T08:00:00Z", "2026-03-09T07:00:00Z"],
	["instant", "2300-06-15T12:00:00.000001Z", "2300-06-15T12:00:00.000002Z"],
	["wall", "2011-12-30T15:00:00Z", "2011-12-31T06:00:00Z"],
	["text", "2026-03-08T22:00:00Z", "2026-03-08T23:00:00Z"],
	["seconds", "1969-12-31T23:59:59.999999Z", "1970-01-01T00:00:00.000001Z"],
] as const)(
	"%s bounds are exact, scoped and absent only for no observations",
	async (name, first, last) => {
		expect(await sqlTimeBounds(request(name), read)).toEqual({ first: at(first), last: at(last) });
		await Promise.all(
			["b", "c"].map((id) =>
				expect(sqlTimeBounds(request(name, id), read)).rejects.toMatchObject({
					code: "RANGE_INVALID",
				}),
			),
		);
		expect(await sqlTimeBounds(request(name, "d"), read)).toBeUndefined();
		expect(await sqlTimeBounds(request(name, "missing"), read)).toBeUndefined();
	},
);

it("filters, locks and required entries all restrict the same population", async () => {
	const base = request("gap");
	const filter = { member: "ev.team", op: "equals" as const, values: ["blue"] };
	const entry = { on: "ev", filter };
	await expect(sqlTimeBounds(base, read)).rejects.toMatchObject({ code: "RANGE_INVALID" });
	const stamp = at("2011-12-30T15:00:00Z");
	const filters = [{ filters: filter }, { locks: [entry] }, { required: [entry] }];
	await Promise.all(
		filters.map((extra) =>
			expect(sqlTimeBounds({ ...base, ...extra }, read)).resolves.toEqual({
				first: stamp,
				last: stamp,
			}),
		),
	);
});

it("refuses a non-time member before reading and a malformed answer before reporting", async () => {
	const bad = { run: () => Promise.resolve({ rows: [[null, "1"]] }) };
	await expect(sqlTimeBounds(request("team"), bad)).rejects.toMatchObject({ code: "TIME_UNKNOWN" });
	await expect(sqlTimeBounds(request("instant"), bad)).rejects.toMatchObject({
		code: "ANSWER_INVALID",
	});
});

it("a native date is the calendar's first midnight, independent of the database date style", async () => {
	await db.exec(
		"SET DateStyle = German; INSERT INTO events VALUES (9,'one','havana','red','2026-11-01')",
	);
	try {
		const requestDate = { ...request("date", "havana"), calendar: calendarIn("America/Havana") };
		const midnight = at("2026-11-01T04:00:00Z");
		expect(await sqlTimeBounds(requestDate, read)).toEqual({ first: midnight, last: midnight });
	} finally {
		await db.exec("RESET DateStyle");
	}
});

it("rechecks the visible population in one statement each time", async () => {
	const query = request("instant", "new");
	const calls: string[] = [];
	const watch: typeof read = {
		run: (sql) => {
			calls.push(sql.text);
			return read.run(sql);
		},
	};
	expect(await sqlTimeBounds(query, watch)).toBeUndefined();
	await db.exec("INSERT INTO events VALUES(10,'one','new','red',NULL,'2026-03-08Z')");
	const midnight = at("2026-03-08T00:00:00Z");
	expect(await sqlTimeBounds(query, watch)).toEqual({ first: midnight, last: midnight });
	await db.exec("UPDATE events SET owner='other' WHERE id=10");
	expect(await sqlTimeBounds(query, watch)).toBeUndefined();
	expect(calls).toHaveLength(3);
});

it("a native wall clock follows its repeated-hour rule under any database date style", async () => {
	await db.exec(`SET DateStyle = German;
 CREATE TABLE event (id int PRIMARY KEY, org_id text, wall timestamp);
 INSERT INTO event VALUES (1,'one','2026-11-01 01:30:00.000001')`);
	try {
		const bounds = (dimension: string) =>
			sqlTimeBounds({ ...request("wall"), model: zoneModel, source: "event", dimension }, read);
		const earlier = at("2026-11-01T05:30:00.000001Z");
		const later = at("2026-11-01T06:30:00.000001Z");
		expect(await bounds("event.wallEarlier")).toEqual({ first: earlier, last: earlier });
		expect(await bounds("event.wallLater")).toEqual({ first: later, last: later });
		await expect(bounds("event.wallExclude")).rejects.toMatchObject({ code: "RANGE_INVALID" });
	} finally {
		await db.exec("RESET DateStyle");
	}
});
