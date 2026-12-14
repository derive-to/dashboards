import { checkCatalog, defineModel } from "@derive-to/dashboards-core";
import { runQuery, sqlTimeBounds } from "@derive-to/dashboards-core/engine";
import { DuckDBInstance } from "@duckdb/node-api";
import { afterAll, assert, beforeAll, expect, it } from "vitest";
import { sql } from "../../core/src/engine/sql";
import { deriveDashboards, duckdbConnection } from "../src/index";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		sales: {
			in: "main",
			table: "sales",
			key: ["id"],
			tenant: { columns: { org: "org" } },
			policy: "all",
			measures: {
				revenue: {
					kind: "sum",
					of: "price",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				tripled: {
					kind: "sum",
					of: { op: "*", args: [{ lit: 3 }, { col: "price" }] },
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
			},
			dimensions: {
				id: { kind: "string", column: "id", collation: "binary" },
				customer: { kind: "string", column: "customer", collation: "binary" },
				at: { kind: "time", column: "sold", storage: "timestamptz" },
			},
			records: { columns: ["id", "at"], order: [["at", "asc"]] },
		},
	},
});

let db: DuckDBInstance;
let connection: ReturnType<typeof duckdbConnection>;
let handler: (request: Request) => Promise<Response>;
beforeAll(async () => {
	db = await DuckDBInstance.create(":memory:");
	const c = await db.connect();
	try {
		await c.run(`CREATE TABLE sales (id VARCHAR PRIMARY KEY, org VARCHAR COLLATE NOCASE, customer VARCHAR, price DECIMAL(38,2), sold TIMESTAMPTZ);
			INSERT INTO sales VALUES ('a','A','Alpha',9007199254740993.01,'2026-11-01 10:11:12.123456+00'),
			('b','A','Alpha',1.02,'2026-11-01 10:11:12.123456+00'),('c','A','Beta',4.05,NULL),('d','a','Private',999,NULL);
			CREATE VIEW recent AS SELECT * FROM sales;`);
	} finally {
		c.closeSync();
	}
	connection = duckdbConnection(db);
	handler = deriveDashboards({
		model,
		secret: "duckdb-test-secret-for-stable-records",
		connections: { main: connection },
		viewer: () => ({ id: "owner", tenant: { org: "A" } }),
		access: { can: () => true },
	}).handler;
});
afterAll(() => {
	db.closeSync();
});
const base = {
	kind: "aggregate",
	source: "sales",
	measures: [{ id: "m1", measure: "sales.revenue" }],
};
async function ask(path: string, body: unknown) {
	const res = await handler(
		new Request(`http://app.test/api/dashboards/query/${path}`, {
			method: "POST",
			body: JSON.stringify(body),
		}),
	);
	const result: unknown = await res.json();
	expect(res.status).toBe(200);
	return result;
}
function cursorOf(page: unknown) {
	if (page === null || typeof page !== "object" || !("next" in page))
		throw new Error("missing cursor");
	return page.next;
}
const decimal = (v: string) => ({ t: "decimal", v });
it("reads exact tenant revenue, top customers, Other, and the daily trend", async () => {
	expect(
		await ask("run", {
			query: {
				...base,
				dimensions: [{ id: "d1", member: "sales.customer" }],
				limit: 1,
				total: true,
				other: true,
			},
		}),
	).toMatchObject({
		rows: [
			["Alpha", decimal("9007199254740994.03")],
			[{ mark: "other" }, decimal("4.05")],
			[{ mark: "all" }, decimal("9007199254740998.08")],
		],
	});
	expect(
		await ask("run", {
			query: {
				...base,
				time: {
					dimension: "sales.at",
					grain: "day",
					range: { from: "2026-11-01", to: "2026-11-03" },
				},
			},
		}),
	).toMatchObject({ rows: [["2026-11-01", decimal("9007199254740994.03")]] });
});
it("pages tied microsecond timestamps and nulls without losing a record", async () => {
	const first = await ask("records", { query: base, limit: 1 });
	expect(first).toMatchObject({ rows: [["a", "2026-11-01T10:11:12.123456Z"]] });

	expect(await ask("records", { query: base, after: cursorOf(first), limit: 3 })).toMatchObject({
		rows: [
			["b", "2026-11-01T10:11:12.123456Z"],
			["c", null],
		],
	});
});
it("describes tables, views, decimal scale and the result of model SQL", async () => {
	const schema = await connection.introspect();
	expect(checkCatalog(model, schema)).toEqual([]);
	expect(schema.tables.find((t) => t.name === "recent")).toMatchObject({ kind: "view", keys: [] });
	expect(await connection.describe?.("SELECT price AS amount FROM sales", ["amount"])).toEqual([
		{ name: "amount", type: "numeric", precision: 38, scale: 2, nullable: true },
	]);
});
const options = () => ({
	signal: new AbortController().signal,
	deadline: Date.now() + 5000,
	maxRows: 10,
});
it("keeps all reads in one read-only snapshot across a concurrent commit", async () => {
	const writer = await db.connect();
	try {
		const result = await connection.session(options(), async (s) => {
			const statement = { text: "SELECT count(*) FROM sales", params: [] };
			const first = await s.run(statement);
			await writer.run("INSERT INTO sales (id,org) VALUES ('extra','separate')");
			expect(await s.run(statement)).toEqual(first);
		});
		expect(result.consistency).toBe("snapshot");
		await expect(
			connection.session(options(), (s) => s.run({ text: "DELETE FROM sales", params: [] })),
		).rejects.toThrow(/read.only/iu);
	} finally {
		writer.closeSync();
	}
});
it("sums and scales beyond 38 digits without double rounding", async () => {
	const c = await db.connect();
	try {
		await c.run(
			`INSERT INTO sales (id, org, price) VALUES ('big1','A',999999999999999999999999999999999999.99),('big2','A',999999999999999999999999999999999999.99)`,
		);
		expect(
			await ask("run", { query: { ...base, measures: [{ id: "m1", measure: "sales.tripled" }] } }),
		).toMatchObject({ rows: [[decimal("6000000000000000000027021597764222994.18")]] });
	} finally {
		await c.run("DELETE FROM sales WHERE id IN ('big1','big2')");
		c.closeSync();
	}
});
it("interrupts overdue native reads and a subsequent session succeeds", async () => {
	await expect(
		connection.session({ ...options(), deadline: Date.now() + 100 }, (s) =>
			s.run({ text: "SELECT sum(sin(i)) FROM range(10000000000) t(i)", params: [] }),
		),
	).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
	expect(
		(await connection.session(options(), (s) => s.run({ text: "SELECT 1", params: [] }))).value
			.rows,
	).toEqual([[1]]);
});

it.each([
	["2026-11-01", "America/Havana", "2026-11-01T04:00:00Z"],
	["2009-11-01", "America/St_Johns", "2009-11-01T03:30:00Z"],
])("reads the start of %s in %s when midnight repeats", async (day, zone, expected) => {
	const dialect = connection.dialect;
	const statement = dialect.compile(
		sql`SELECT ${dialect.dateMicros(sql`CAST(${day} AS DATE)`, zone)}`,
	);
	const read = await connection.session(options(), (s) => s.run(statement));
	expect(read.value.rows).toEqual([[String(BigInt(Date.parse(expected)) * 1000n)]]);
});

it("compares text relationship keys by code point when a tenant comes through its parent", async () => {
	const c = await db.connect();
	try {
		await c.run(`CREATE TABLE account (id VARCHAR PRIMARY KEY, org VARCHAR);
			CREATE TABLE payment (id INTEGER PRIMARY KEY, account_id VARCHAR COLLATE NOCASE);
			INSERT INTO account VALUES ('Acme','A'),('ACME','B');
			INSERT INTO payment VALUES (1,'Acme'),(2,'ACME'),(3,'ACME')`);
	} finally {
		c.closeSync();
	}
	const joined = defineModel({
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			account: {
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org" } },
				policy: "all",
				measures: {},
				dimensions: {},
			},
			payment: {
				in: "main",
				key: ["id"],
				tenant: { via: "account" },
				policy: "all",
				joins: {
					account: { to: "account", relationship: "many_to_one", on: [["account_id", "id"]] },
				},
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {},
			},
		},
	});
	const input = {
		model: joined,
		principal: { channel: "user" as const, viewer: { id: "u1", tenant: { org: "A" } } },
		query: {
			kind: "aggregate" as const,
			source: "payment",
			measures: [{ id: "m1" as const, measure: "payment.count" }],
		},
		calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
		now: new Date(),
	};
	const read = await connection.session(options(), (s) => runQuery(input, s, connection.dialect));
	expect(read.value.answer.rows).toEqual([[{ t: "int", v: "1" }]]);
});

it("preserves distinct keys and their cursor order on NOCASE columns", async () => {
	const c = await db.connect();
	try {
		await c.run(
			"CREATE TABLE sorted_keys (id VARCHAR COLLATE NOCASE); INSERT INTO sorted_keys VALUES ('b'), ('A'), ('a'), ('B')",
		);
	} finally {
		c.closeSync();
	}
	const sorted = defineModel({
		version: 1,
		sources: {
			item: {
				in: "main",
				sql: "SELECT id FROM sorted_keys -- projected key",
				key: ["id"],
				unproven: true,
				measures: { different: { kind: "count", distinct: "id", merge: "none" } },
				dimensions: { name: { kind: "string", column: "id", collation: "binary" } },
				records: { columns: ["name"] },
			},
		},
	});
	const api = deriveDashboards({
		model: sorted,
		connections: { main: connection },
		viewer: () => ({ id: "alice" }),
		access: { can: () => true },
		secret: "duckdb-sorted-records-test-secret",
	});
	const query = {
		kind: "aggregate",
		source: "item",
		measures: [{ id: "m1", measure: "item.different" }],
	};
	const read = async (path: string, body: unknown) => {
		const response = await api.handler(
			new Request(`http://app.test/api/dashboards/query/${path}`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		);
		const result: unknown = await response.json();
		expect(response.status).toBe(200);
		return result;
	};
	expect(await read("run", { query })).toMatchObject({ rows: [[{ t: "int", v: "4" }]] });
	const first = await read("records", { query, limit: 2 });
	expect(first).toMatchObject({ rows: [["A"], ["B"]] });
	expect(await read("records", { query, limit: 2, after: cursorOf(first) })).toMatchObject({
		rows: [["a"], ["b"]],
	});
	expect(await connection.describe?.(sorted.sources.item.sql, ["id"])).toMatchObject([
		{ name: "id", type: "text" },
	]);
});

it("recognizes native nonfinite numbers and follows the text grammar for stored amounts", async () => {
	const d = connection.dialect;
	const units = d.minorUnits;
	assert.isDefined(units);
	const cents = { stored: "minor_units", scale: 2 } as const;
	const decimalStorage = { stored: "decimal", scale: 2 } as const;
	const statement =
		d.compile(sql`SELECT ${d.notFinite(sql`'NaN'::FLOAT`)}, ${d.notFinite(sql`'Infinity'::DOUBLE`)},
		${d.notFinite(sql`'nan'::VARCHAR`)}, ${units(sql`'10.00'`, cents)}, ${units(sql`'10.'`, decimalStorage)},
		${units(sql`'10.0000'`, decimalStorage)}, ${units(sql`'10'`, cents)}`);
	const read = await connection.session(options(), (s) => s.run(statement));
	expect(read.value.rows).toEqual([[true, true, false, null, null, "1000", "10"]]);
	expect(
		await connection.describe?.("SELECT TIMESTAMP_NS '2026-12-10 00:00:00.123456789' AS t", ["t"]),
	).toMatchObject([{ name: "t", type: "timestamp" }]);
	expect(() => duckdbConnection(db, { schema: "" })).toThrow(/schema/u);
});

it("folds UUID text in both ordering and positional filters", async () => {
	const d = connection.dialect;
	const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
	const column = sql`CAST(${id} AS UUID)`;
	const statement = d.compile(sql`SELECT ${d.fold(column)}, ${d.foldOnto(column, [[65, 97]])}`);
	const result = await connection.session(options(), (s) => s.run(statement));
	expect(result.value.rows).toEqual([[id, id]]);
});

it("distinguishes an unreadable wall clock from an empty time selection", async () => {
	const wall = (column: string) =>
		({
			kind: "time",
			column,
			storage: { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "exclude" } },
		}) as const;
	const clocks = defineModel({
		version: 1,
		sources: {
			ev: {
				in: "main",
				sql: "SELECT 1 AS id, TIMESTAMP 'infinity' AS wall, TIMESTAMP '2026-01-01' AS start_time, NULL::TIMESTAMP AS blank",
				key: ["id"],
				policy: "all",
				measures: {},
				dimensions: { wall: wall("wall"), start: wall("start_time"), blank: wall("blank") },
			},
		},
	});
	const bounds = (dimension: string) =>
		connection.session(options(), (s) =>
			sqlTimeBounds(
				{
					model: clocks,
					source: "ev",
					dimension,
					principal: { channel: "user", viewer: { id: "a" } },
					calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
					now: new Date(0),
				},
				s,
				connection.dialect,
			),
		);
	expect((await bounds("ev.start")).value).toEqual({
		first: 1767225600000000n,
		last: 1767225600000000n,
	});
	expect((await bounds("ev.blank")).value).toBeUndefined();
	await expect(bounds("ev.wall")).rejects.toMatchObject({ code: "RANGE_INVALID" });
});
