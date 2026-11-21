import { describe, expect, it } from "vitest";
import { deriveDashboards, StartError } from "../src/index";
import { doc, fixtureOptions } from "./fixture";

/**
 * The options are checked by one schema (`dashOptionsSchema` in core, held to the `DashOptions`
 * type key by key at every depth, so the two cannot drift): a misspelt option at any depth is
 * refused at start with the one it most likely meant, a value of the wrong type is refused at its
 * path, and a secret too short to be a key is refused. Each is a `StartError`, OPTIONS_INVALID.
 */
const start = (extra: Record<string, unknown>) => () =>
	deriveDashboards({ ...fixtureOptions().options, ...extra } as never);

/** The refusal of starting with these options: its code and its lines, or "started". */
function refusal(extra: Record<string, unknown>): string {
	try {
		start(extra)();
		return "started";
	} catch (error) {
		return error instanceof StartError ? `${error.code}\n${error.message}` : String(error);
	}
}

describe("deriveDashboards' options", () => {
	it.each([
		["secrt", "x".repeat(48), /^secrt: Unknown key "secrt"\. Did you mean "secret"\?/mu],
		["dashbaords", [{ key: "tasks", document: doc }], /Did you mean "dashboards"\?/u],
		["cache", { tll: 5 }, /^cache\.tll: Unknown key "tll"\. Did you mean "ttl"\?/mu],
		[
			"query",
			{ maxrows: 5 },
			/^query\.maxrows: Unknown key "maxrows"\. Did you mean "maxRows"\?/mu,
		],
		[
			"access",
			{ can: () => true, sensitve: () => false },
			/Unknown key "sensitve"\. Did you mean "sensitive"\?/u,
		],
		["time", { timeZone: "UTC" }, /^time\.timeZone: .*Did you mean "timezone"\?/mu],
		["advanced", { background: {} }, /^advanced\.background: Unknown key "background"\./mu],
		[
			"advanced",
			{ backgroundTasks: { handlr: () => null } },
			/^advanced\.backgroundTasks\.handlr: Unknown key "handlr"\. Did you mean "handler"\?/mu,
		],
		["compose", { unfitt: "refuse" }, /^compose\.unfitt: .*Did you mean "unfit"\?/mu],
	])(
		"refuses %s with a misspelt key, naming the option it most likely meant",
		(key, value, says) => {
			const refused = refusal({ [key]: value });
			expect(refused).toMatch(/^(?:OPTIONS|ACCESS)_INVALID\n/u);
			expect(refused).toMatch(says);
		},
	);

	it.each([
		["cache", { quantum: 0 }, "cache.quantum"],
		["cache", { quantum: -60 }, "cache.quantum"],
		["cache", { quantum: 0.5 }, "cache.quantum"],
		["cache", { quantum: Number.NaN }, "cache.quantum"],
		["cache", { ttl: -1 }, "cache.ttl"],
		["query", { maxRows: 0 }, "query.maxRows"],
		["query", { concurrency: 1.5 }, "query.concurrency"],
		["time", { weekStart: 2 }, "time.weekStart"],
		["time", { fiscalYearStartMonth: 13 }, "time.fiscalYearStartMonth"],
		["time", { timezone: "Mars/Olympus" }, "time.timezone"],
		["advanced", { backgroundTasks: { handler: "later" } }, "advanced.backgroundTasks.handler"],
		["onError", "log", "onError"],
		["now", new Date(0), "now"],
		["drill", "off", "drill"],
		["widgetKinds", "gauge", "widgetKinds"],
		["itemLinks", { __proto__: null, constructor: "/x/{id}" }, "itemLinks.constructor"],
		["secondaryStorage", { get: () => null }, "secondaryStorage"],
	])("refuses %s of the wrong value, at its path", (key, value, path) => {
		const refused = refusal({ [key]: value });
		expect(refused.split("\n")[0]).toBe("OPTIONS_INVALID");
		expect(refused).toContain(`\n${path}: `);
	});

	it("names every problem at once", () => {
		const refused = refusal({ secrt: "x".repeat(48), dashbaords: [], cache: { quantum: 0 } });
		expect(refused).toMatch(/secrt[\s\S]*dashbaords/u);
		expect(refused).toContain("\ncache.quantum: A whole number of seconds, at least 1.");
	});

	it("refuses a secret shorter than 32 bytes, and takes one of 32", () => {
		expect(refusal({ secret: "abc" })).toMatch(
			/^secret: `secret` is 3 bytes long; a key needs at least 32 \(openssl rand -base64 32\)\./mu,
		);
		expect(refusal({ secret: "x".repeat(31) })).toMatch(/31 bytes/u);
		expect(refusal({ secret: "x".repeat(32) })).toBe("started");
	});

	it("takes every option the type has", () => {
		expect(
			refusal({
				basePath: "/api/dashboards",
				queryLog: false,
				secret: "s".repeat(44),
				query: { deadlineMs: 1000, maxRows: 10, maxBatch: 2, concurrency: 1 },
				cache: { ttl: 0, staleTtl: 1, quantum: 60 },
				secondaryStorage: {
					get: () => null,
					set: () => Promise.resolve(),
					delete: () => Promise.resolve(),
				},
				time: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
				advanced: { backgroundTasks: { handler: () => null } },
				now: () => new Date(0),
				compose: { unfit: "drop_and_report", optOutDrops: ["viewer"] },
				onError: () => null,
				widgetKinds: ["gauge"],
				trustedOrigins: ["https://app.example.com"],
				itemLinks: { task: "/tasks/{id}" },
				drill: false,
			}),
		).toBe("started");
	});

	it("refuses a code dashboard whose widget kind no renderer draws, naming the kinds", () => {
		const byStatus = doc.widgets["byStatus"];
		const document = {
			...doc,
			widgets: { ...doc.widgets, byStatus: { ...byStatus, kind: "barr" } },
		};
		const refused = refusal({ dashboards: [{ key: "tasks", document }] });
		expect(refused).toMatch(/^WIDGET_KIND_UNKNOWN\n/u);
		expect(refused).toMatch(
			/dashboards\.0\.document\.widgets\.byStatus\.kind: The dashboard "tasks" has a widget "byStatus" of kind "barr", which no renderer draws\. Did you mean "bar"\?/u,
		);
		expect(refusal({ dashboards: [{ key: "tasks", document }], widgetKinds: ["barr"] })).toBe(
			"started",
		);
	});
});
