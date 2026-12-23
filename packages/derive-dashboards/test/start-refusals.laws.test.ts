import { readFileSync } from "node:fs";
import { defineKind, START_REFUSALS } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
	AccessOptionError,
	DashboardDocumentError,
	deriveDashboards,
	StartError,
} from "../src/index";
import { doc, fixtureOptions } from "./fixture";

/**
 * Every start-up refusal is one error: a `StartError` whose code is in the registry
 * (`START_REFUSALS`, or DOCUMENT_INVALID for a code dashboard) and whose issues name each problem
 * at its path in the options. A host can `instanceof` and `switch` on it, never match a message.
 * Each registered start check has a case here, and no start-up file throws anything else.
 */

const { options } = fixtureOptions();
const numberAgain = defineKind("number", {
	label: "Number",
	options: z.object({}),
	queries: {},
	start: () => ({ options: {}, size: { w: 2, h: 2 } }),
});
const plugin = (id: string) => ({ id, version: "0.0.0" });
const layout = [{ widget: "byStaus", x: 0, y: 0, w: 6, h: 4 }];
const tabs = [{ id: "main", title: "Overview", layout }];

/**
 * One way to get each start check wrong, the code it is refused with, a path it names, and where
 * a host reads it, the words it says.
 */
const CASES: [
	string,
	Record<string, unknown>,
	string,
	readonly (string | number)[],
	(string | RegExp)?,
][] = [
	["a misspelt option", { secrt: "x".repeat(40) }, "OPTIONS_INVALID", ["secrt"]],
	["a nested misspelt option", { cache: { quantm: 60 } }, "OPTIONS_INVALID", ["cache", "quantm"]],
	["a cache quantum of 0", { cache: { quantum: 0 } }, "OPTIONS_INVALID", ["cache", "quantum"]],
	[
		"an unknown shared connection",
		{ query: { shareReads: ["typo"] } },
		"CONNECTIONS_INVALID",
		["query", "shareReads", 0],
	],
	["no access", { access: undefined }, "ACCESS_INVALID", ["access"]],
	[
		"an invalid model",
		{ model: { ...options.model, sources: {} } },
		"MODEL_INVALID",
		["model", "sources"],
	],
	[
		"a missing connection",
		{ connections: {} },
		"CONNECTIONS_INVALID",
		["connections", "main"],
		'The model reads "main", which `connections` does not have.',
	],
	[
		"a connection that is not one",
		{ connections: { main: { query: 1 } } },
		"CONNECTIONS_INVALID",
		["connections", "main"],
	],
	[
		"an item link to no source",
		{ itemLinks: { taks: "/t/{id}" } },
		"ITEM_LINK_INVALID",
		["itemLinks", "taks"],
	],
	[
		"an item link with a tab",
		{ itemLinks: { task: "/\t/evil.example/{id}" } },
		"ITEM_LINK_INVALID",
		["itemLinks", "task"],
	],
	[
		"two plugins with one id",
		{ plugins: [plugin("p"), plugin("p")] },
		"PLUGIN_ID_INVALID",
		["plugins", 1, "id"],
	],
	[
		"a plugin named like a call",
		{ plugins: [plugin("meta")] },
		"PLUGIN_ID_INVALID",
		["plugins", 0, "id"],
		/"meta" is a name the library uses/u,
	],
	[
		"a plugin named cache, where api.cache lives beside the calls",
		{ plugins: [plugin("cache")] },
		"PLUGIN_ID_INVALID",
		["plugins", 0, "id"],
		/"cache" is a name the library uses/u,
	],
	[
		"a kind named like one of the library's",
		{ kinds: [numberAgain] },
		"KIND_INVALID",
		["kinds", 0],
	],
	[
		"two dashboards with one key",
		{
			dashboards: [
				{ key: "o", document: doc },
				{ key: "o", document: doc },
			],
		},
		"DASHBOARD_KEY_DUPLICATE",
		["dashboards", 1, "key"],
	],
	[
		"a layout entry for no widget",
		{ dashboards: [{ key: "o", document: { ...doc, tabs } }] },
		"DOCUMENT_INVALID",
		["tabs", 0, "layout", 0, "widget"],
	],
	[
		"a document that is not one",
		{ dashboards: [{ key: "o", document: { ...doc, lock: [] } }] },
		"DOCUMENT_INVALID",
		["lock"],
	],
	[
		"a document with a blank title",
		{ dashboards: [{ key: "bad", document: { ...doc, meta: { title: "" } } }] },
		"DOCUMENT_INVALID",
		["meta", "title"],
		'The dashboard "bad" is not a valid document: meta.title',
	],
	[
		"a widget of no renderer's kind",
		{
			dashboards: [
				{
					key: "o",
					document: {
						...doc,
						widgets: { byStatus: { ...doc.widgets["byStatus"], kind: "gauge" } },
					},
				},
			],
		},
		"WIDGET_KIND_UNKNOWN",
		["dashboards", 0, "document", "widgets", "byStatus", "kind"],
	],
];

/** What starting with these options throws, or undefined when it starts. */
function thrown(extra: Record<string, unknown>): unknown {
	try {
		deriveDashboards({ ...options, ...extra } as never);
		return undefined;
	} catch (error) {
		return error;
	}
}

const REGISTERED = new Set([...Object.keys(START_REFUSALS), "DOCUMENT_INVALID"]);

describe("every start-up refusal", () => {
	it.each(CASES)(
		"%s: is a StartError with a registered code, naming the path",
		(_name, extra, code, path, says = "") => {
			const error = thrown(extra);
			expect(error).toBeInstanceOf(StartError);
			expect(REGISTERED.has(code)).toBe(true);
			expect(error).toMatchObject({
				code,
				// oxlint-disable-next-line typescript/no-unsafe-assignment -- an asymmetric matcher is typed any by Vitest
				issues: expect.arrayContaining([expect.objectContaining({ path })]),
			});
			expect(String(error)).toMatch(says);
		},
	);

	it("has a case for every start check the registry lists", () => {
		const covered = new Set(CASES.map(([, , code]) => code));
		expect(Object.keys(START_REFUSALS).filter((code) => !covered.has(code))).toEqual([]);
	});

	it("keeps the kinds hosts already catch: access and a code dashboard's document", () => {
		expect(thrown({ access: undefined })).toBeInstanceOf(AccessOptionError);
		expect(thrown({ dashboards: [{ key: "o", document: { ...doc, tabs } }] })).toBeInstanceOf(
			DashboardDocumentError,
		);
	});

	it("is thrown as nothing else by the files that check the options at start", () => {
		const files = ["index.ts", "grant.ts", "dashboard-documents.ts"];
		const plain = files.filter((file) =>
			/new (?:Type)?Error\(/u.test(
				readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
			),
		);
		expect(plain).toEqual([]);
	});
});

describe("a layout entry for a widget the code dashboard lacks", () => {
	it("is refused with the widget it most likely meant", () => {
		const error = thrown({ dashboards: [{ key: "o", document: { ...doc, tabs } }] });
		expect(String(error)).toMatch(
			/"byStaus" is not a widget of the dashboard\. Did you mean "byStatus"\?/u,
		);
	});
});
