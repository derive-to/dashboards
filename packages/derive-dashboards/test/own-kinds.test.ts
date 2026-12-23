import { type Doc, defineKind } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createTables, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

/** A kind of the host's own on the server: its options checked as it is edited; and a document filled in per viewer. */
const adapter = pgliteAdapter(new PGlite());
beforeAll(() => createTables(adapter));

const pledge = defineKind("pledge", {
	label: "Pledge",
	options: z.object({ target: z.number().positive(), site: z.string().optional() }),
	queries: { raised: "required", before: "optional" },
	start: () => ({ options: { target: 100 }, size: { w: 4, h: 3 } }),
});
const { options } = fixtureOptions();
const dash = deriveDashboards({
	...options,
	database: adapter,
	kinds: [pledge],
	widgetKinds: ["withheld"],
	resolveDocument: (doc, { viewer }) => {
		if (doc.meta.title === "Lock") return { ...doc, tabs: [] };
		return doc.meta.title === "Withheld" ? withheld(doc) : named(doc, viewer.id);
	},
});
/** Each widget as one that says it is not for this viewer. */
const withheld = (doc: Doc): Doc => ({
	...doc,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, { title }]) => [
			id,
			{ kind: "withheld", title, queries: {} },
		]),
	),
});
/** `{who}` in a title is the person reading. */
const named = (doc: Doc, who: string): Doc => ({
	...doc,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, w]) => [
			id,
			{ ...w, title: w.title.replace("{who}", who) },
		]),
	),
});

type Answer = {
	dashboardId?: string;
	document?: Doc;
	shown?: Doc;
	error?: { code: string; message: string };
};
const ask = async (path: string, body: unknown) =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each test reads its own answer's fields
	(await call(path, "admin", body, { handler: dash.handler })) as unknown as {
		status: number;
		body: Answer;
	};
const raised = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};
const RAISED = { raised };
const add = (display: object, queries: object = RAISED) => ({
	commandId: crypto.randomUUID(),
	type: "widget.add",
	tab: "main",
	id: "a",
	widget: { kind: "pledge", title: "For {who}", queries, display },
	at: { x: 0, y: 0, w: 4, h: 3 },
});
const fresh = async (title: string) =>
	(await ask("/dashboards/new", { title })).body.dashboardId ?? "";
const apply = (dashboardId: string, revision: number, command: object) =>
	ask("/dashboards/draft/apply", { dashboardId, expectedRevision: revision, commands: [command] });

describe("a kind of the host's own, on the server", () => {
	it("is refused with where its options do not fit, and without a query it needs", async () => {
		const id = await fresh("Pledges");
		const wrong = await apply(id, 0, add({ target: -1 }));
		expect(wrong.body.error?.code).toBe("EDIT_REFUSED");
		expect(wrong.body.error?.message).toContain("target");
		expect((await apply(id, 0, add({ target: 5 }, {}))).body.error?.message).toContain("raised");
		expect((await apply(id, 0, add({ target: 5, keepFilters: true }))).status).toBe(200);
	});

	it("is edited one option at a time, checked as a whole", async () => {
		const id = await fresh("One option");
		await apply(id, 0, add({ target: 5 }));
		const set = (edit: object) => ({
			commandId: crypto.randomUUID(),
			type: "widget.update",
			id: "a",
			options: edit,
		});
		expect((await apply(id, 1, set({ set: { site: "north" } }))).status).toBe(200);
		expect((await apply(id, 2, set({ remove: ["target"] }))).body.error?.code).toBe("EDIT_REFUSED");
	});
});

describe("a document filled in for its viewer", () => {
	const publish = async (title: string) => {
		const id = await fresh(title);
		await apply(id, 0, add({ target: 5 }));
		await ask("/dashboards/draft/publish", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: id,
			head: 0,
		});
		return ask("/dashboards/get", { dashboardId: id });
	};

	it("is shown beside the saved one, which stays as it was", async () => {
		const { body } = await publish("Per person");
		expect(body.shown?.widgets.a?.title).toBe("For u1");
		expect(body.document?.widgets.a?.title).toBe("For {who}");
	});

	it("may draw a widget as another kind, which is what its tile runs as", async () => {
		const { body } = await publish("Withheld");
		expect(body.shown?.widgets.a?.kind).toBe("withheld");
		expect(body.document?.widgets.a?.kind).toBe("pledge");
	});

	it("may not take a tab, a widget or the lock away", async () => {
		expect((await publish("Lock")).status).toBe(500);
	});
});
