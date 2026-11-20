import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { doc, fixtureOptions } from "./fixture";

/**
 * The options are checked against one table of every option (`DASH_OPTION_FIELDS` in core,
 * written against the `DashOptions` type, so the two cannot drift): a misspelt one is refused
 * at start with the one it most likely meant, and a secret too short to be a key is refused.
 */
const start = (extra: Record<string, unknown>) => () =>
	deriveDashboards({ ...fixtureOptions().options, ...extra } as never);

describe("deriveDashboards' options", () => {
	it.each([
		[
			"secrt",
			"x".repeat(48),
			/"secrt" is not a field of deriveDashboards' options\. Did you mean "secret"\?/u,
		],
		[
			"dashbaords",
			[{ key: "tasks", document: doc }],
			/"dashbaords" .*Did you mean "dashboards"\?/u,
		],
		["cache", { tll: 5 }, /cache: "tll" is not a field of cache\. Did you mean "ttl"\?/u],
		["query", { maxrows: 5 }, /query: "maxrows" .*Did you mean "maxRows"\?/u],
		["access", { can: () => true, sensitve: () => false }, /access: "sensitve" .*"sensitive"/u],
		["time", { timeZone: "UTC" }, /time: "timeZone" .*Did you mean "timezone"\?/u],
		["advanced", { background: {} }, /advanced: "background" is not a field of advanced/u],
	])("refuses %s, naming the option it most likely meant", (key, value, message) => {
		expect(start({ [key]: value })).toThrow(message);
	});

	it("names every misspelt option at once", () => {
		expect(start({ secrt: "x".repeat(48), dashbaords: [] })).toThrow(/secrt[\s\S]*dashbaords/u);
	});

	it("refuses a secret shorter than 32 bytes, and takes one of 32", () => {
		expect(start({ secret: "abc" })).toThrow(
			/`secret` is 3 bytes long; a key needs at least 32 \(openssl rand -base64 32\)\./u,
		);
		expect(start({ secret: "x".repeat(31) })).toThrow(/31 bytes/u);
		expect(start({ secret: "x".repeat(32) })).not.toThrow();
	});

	it("takes every option the type has", () => {
		expect(
			start({
				basePath: "/api/dashboards",
				queryLog: false,
				secret: "s".repeat(44),
				query: { deadlineMs: 1000, maxRows: 10, maxBatch: 2, concurrency: 1 },
				cache: { ttl: 1, staleTtl: 1, quantum: 60 },
				time: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
				advanced: { backgroundTasks: { handler: () => null } },
				now: () => new Date(0),
				compose: {},
				onError: () => null,
				widgetKinds: ["gauge"],
			}),
		).not.toThrow();
	});

	it("refuses a code dashboard whose widget kind no renderer draws, naming the kinds", () => {
		const byStatus = doc.widgets["byStatus"];
		const document = { ...doc, widgets: { byStatus: { ...byStatus, kind: "barr" } } };
		expect(start({ dashboards: [{ key: "tasks", document }] })).toThrow(
			/The dashboard "tasks" has a widget "byStatus" of kind "barr", which no renderer draws\. Did you mean "bar"\?/u,
		);
		expect(
			start({ dashboards: [{ key: "tasks", document }], widgetKinds: ["barr"] }),
		).not.toThrow();
	});
});
