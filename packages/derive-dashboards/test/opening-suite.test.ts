import {
	type DashboardResponse,
	defineModel,
	type StoredQuery,
	type TileLine,
} from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
	createTables,
	deriveDashboards,
	perRequest,
	postgresConnection,
	postgresStore,
	type RunSql,
} from "../src/index";
import { type OpeningHost, openingSuite, statementLog } from "../src/testing/index";
import { openingFaults } from "../src/testing/opening-faults";
import { distinct, openingCosts } from "../src/testing/opening-suite";

// The suite a project runs on its own server, run on one whose rules are rows in its database,
// and then on servers that each do one thing wrong: it must refuse every one of them.

const tenant = { columns: { org: "org_id" } };
const text = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
const source = (table: string) =>
	({
		table,
		in: "main",
		key: ["id"],
		tenant,
		policy: "all",
		measures: { count: { kind: "count", merge: "sum" } },
	}) as const;
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		task: { ...source("task"), dimensions: { owner: { ...text("owner"), sensitive: true } } },
		person: { ...source("person"), dimensions: { team: text("team") } },
	},
});
const query = (from: string, by: string): StoredQuery => ({
	kind: "aggregate",
	source: from,
	measures: [{ id: "n", measure: `${from}.count` }],
	dimensions: [{ id: "d", member: `${from}.${by}` }],
});

type Rules = {
	/** Whether the host lets the caller do something, asking the database through `ask`. */
	can: (ask: (text: string, values?: readonly unknown[]) => Promise<boolean>) => {
		allows: (request: Request | undefined, resource: string) => Promise<boolean>;
	};
	/** What its connection does with each statement, asking the database through `ask` too. */
	charts?: (run: RunSql, ask: (text: string) => Promise<boolean>) => RunSql;
	open?: OpeningHost["open"];
};

/** Its rules read once per request: the right way. */
const once: Rules["can"] = (ask) => {
	const allowed = perRequest((_request, viewer: string) =>
		ask("SELECT role = 'admin' AS yes FROM member WHERE id = $1", [viewer]),
	);
	return { allows: (request) => allowed(request, "ann") };
};

async function hostOf({ can, charts = (run) => run, open }: Rules): Promise<OpeningHost> {
	const db = new PGlite();
	await db.exec(`${foldFunctionSql()};
		CREATE TABLE member (id text PRIMARY KEY, role text);
		CREATE TABLE task (id text PRIMARY KEY, org_id text, owner text);
		CREATE TABLE person (id text PRIMARY KEY, org_id text, team text);
		INSERT INTO member VALUES ('ann', 'admin');
		INSERT INTO task VALUES ('t1', 'a', 'ann'), ('t2', 'a', 'bo'), ('t3', 'b', 'cy');
		INSERT INTO person VALUES ('p1', 'a', 'red'), ('p2', 'b', 'blue');`);
	const log = statementLog();
	const rows = log.asks(
		async (sql, values) => (await db.query<Record<string, unknown>>(sql, [...values])).rows,
	);
	const store = postgresStore({ run: rows, transaction: (fn) => fn(rows) });
	await createTables(store);
	const ask = async (sql: string, values: readonly unknown[] = []) =>
		(await rows(sql, values))[0]?.["yes"] === true;
	const rules = can(ask);
	const api = deriveDashboards({
		model,
		basePath: "/api/dashboards",
		viewer: () => ({ id: "ann", tenant: { org: "a" }, roles: [] }),
		access: {
			can: (_viewer, _verb, resource, at) =>
				rules.allows(at?.request, `${resource.kind}:${"id" in resource ? resource.id : ""}`),
			sensitive: () => true,
			everyRead: true,
		},
		connections: {
			main: postgresConnection({
				run: charts(
					log.charts(
						async (sql, values) =>
							(await db.query<unknown[]>(sql, [...values], { rowMode: "array" })).rows,
					),
					ask,
				),
			}),
		},
		database: store,
		trustedOrigins: ["https://app.test"],
	});
	return {
		url: "https://app.test/api/dashboards",
		handler: api.handler,
		queries: [query("task", "owner"), query("person", "team")],
		log,
		...(open === undefined ? {} : { open }),
		close: () => db.close(),
	};
}

openingSuite("rules read from the database once per request", () => hostOf({ can: once }));

/** Hosts that each get one thing wrong, and what the suite says of them. */
const WRONG: Record<string, { rules: Rules; says: RegExp }> = {
	"asks its rules for each question": {
		rules: {
			can: (ask) => ({
				allows: () => ask("SELECT role = 'admin' AS yes FROM member WHERE id = $1", ["ann"]),
			}),
		},
		says: /The same question in one request/u,
	},
	"asks beside each chart's read, worded differently each time": {
		rules: {
			can: once,
			charts: (run, ask) => {
				let asked = 0;
				return async (sql, values, options) => {
					asked += 1;
					await ask(`SELECT role = 'admin' AS yes, ${String(asked)} AS nth FROM member`);
					return run(sql, values, options);
				};
			},
		},
		says: /questions besides the charts' data for 30 tiles/u,
	},
	"reads each chart twice": {
		rules: {
			can: once,
			charts: (run) => async (sql, values, options) => {
				await run(sql, values, options);
				return run(sql, values, options);
			},
		},
		says: /The same chart read, 2 times/u,
	},
	"sends a request for each tile": {
		rules: {
			can: once,
			open: async (dashboardId, send) => {
				const response = await send("/dashboards/get", { dashboardId });
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the library's own answer
				const got = (await response.json()) as DashboardResponse;
				const answers = Object.keys(got.document.widgets).map(async (widgetId, i) => {
					const answer = await send("/dashboards/tiles", { dashboardId, tiles: [{ widgetId }] });
					const [line = ""] = (await answer.text()).split("\n");
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the library's own answer
					return { ...(JSON.parse(line) as TileLine), i };
				});
				return Promise.all(answers);
			},
		},
		says: /31 requests for 30 tiles, and for 1: 2/u,
	},
};

describe("a server that does it wrong is refused", () => {
	it.each(Object.entries(WRONG))("one that %s", async (_name, { rules, says }) => {
		const host = await hostOf(rules);
		const measure = openingCosts(host);
		const one = await measure(distinct(host.queries[0], 1));
		const many = await measure(distinct(host.queries[0], 30));
		await host.close?.();
		expect(openingFaults(one.opened, many.opened).join("\n")).toMatch(says);
	});

	it("one that nothing is heard from, and one whose tiles are not answered", () => {
		const silent = { tiles: 1, requests: 1, unanswered: [], statements: [[]] };
		expect(openingFaults(silent, silent).join("\n")).toMatch(/No chart read was heard/u);
		const refused = { ...silent, unanswered: ["Tile 0 was refused: No."] };
		expect(openingFaults(silent, refused).join("\n")).toMatch(/Tile 0 was refused/u);
	});
});

it("filters by a value its first tile shows", async () => {
	const host = await hostOf({ can: once });
	const { opened, filtered } = await openingCosts(host)([host.queries[0]]);
	await host.close?.();
	/** The values the charts' reads were given. */
	const given = ({ statements }: typeof opened) =>
		statements
			.flat()
			.filter((each) => each.by === "chart")
			.flatMap((each) => each.values);
	expect(given(opened)).not.toContain("ann");
	expect(given(filtered)).toContain("ann");
});
