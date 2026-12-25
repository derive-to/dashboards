// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import { CHARTS_RENDERERS } from "derive-dashboards/charts-react";
import type { Doc, TileResult, Widget } from "derive-dashboards/core";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { defineDataPage, type StoredAnswers } from "derive-dashboards/page";
import { fillPage } from "derive-dashboards/page/fill";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore, PEOPLE } from "../src/app.ts";
import { seed } from "../src/seed.ts";

// The example data page (pages/weekly-ops.html), filled against Acme in-process as a host's own
// job fills one (`dashboards.call`, no HTTP hop), then drawn by the page script. Each chart's
// tile is the dashboards' own: its body is the same DOM a dashboard draws for the same widget
// on the same answer.

const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const db = new PGlite();
const dashboards = acmeDashboards(db, () => NOW);
const ada = PEOPLE["ada"];
if (ada === undefined) throw new Error("Acme has no Ada.");
const { viewer } = ada;
// A path, not a URL: under happy-dom `import.meta.url` is not a file URL.
const page = readFileSync(join(import.meta.dirname, "../pages/weekly-ops.html"), "utf8");

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await seed(db, NOW.getTime());
	await createTables(acmeStore(db));
});
afterAll(() => db.close());

const ask = (path: string, body: unknown) => dashboards.call(path, { body, viewer });

/** Each chart of a filled page: its id, its widget and its stored answers, read from the page as the bundle reads them. */
function chartsOf(): { id: string; widget: Widget; stored: StoredAnswers }[] {
	return [...document.querySelectorAll("dd-chart")].map((element) => {
		const json = (part: string): unknown =>
			JSON.parse(
				element.querySelector(`:scope > script[data-dd="${part}"]`)?.textContent ?? "null",
			);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written by fillPage just above
		return {
			id: element.id,
			widget: json("widget") as Widget,
			stored: json("answer") as StoredAnswers,
		};
	});
}

/** What is inside a page's body. */
const bodyHtml = (html: string) => /<body>([\s\S]*)<\/body>/u.exec(html)?.[1] ?? "";

/** The tile result a dashboard is handed for a chart: its stored main answer, less what the filling step added. */
function tileOf(id: string, stored: StoredAnswers): TileResult {
	const { filledAt: _a, endpoint: _e, labels: _l, ...answer } = stored["main"] ?? {};
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stored answer less what the filling step added
	return { ...(answer as TileResult), widgetId: id };
}

/** React's own ids (`useId`) differ between two trees; everything else must not. */
const bodyOf = (element: Element | null) =>
	(element?.querySelector(".dd-tile-body")?.innerHTML ?? "missing").replaceAll(
		/_r_[\da-z]+_/gu,
		"_r_",
	);

describe("the example page on Acme's model", () => {
	it("checks and fills: five charts, three values, every value written as a headline", async () => {
		const filled = await fillPage(page, ask, { now: NOW, endpoint: "acme (in process)" });
		expect(filled.issues).toEqual([]);
		expect([filled.charts, filled.values]).toEqual([5, 3]);
		const values = [...filled.html.matchAll(/<\/script>([^<]*)<\/dd-value>/gu)].map((m) => m[1]);
		expect(values).toEqual(["601", "68.39%", "$24,282"]);
	});

	it("draws each chart as a dashboard draws the same widget on the same answer", async () => {
		const filled = await fillPage(page, ask, { now: NOW });
		document.body.innerHTML = bodyHtml(filled.html);
		defineDataPage();
		const charts = chartsOf();
		const doc = {
			specVersion: 1,
			meta: { title: "Same widgets" },
			tabs: [
				{
					id: "main",
					title: "Main",
					layout: charts.map((c, i) => ({ widget: c.id, x: 0, y: i * 4, w: 12, h: 4 })),
				},
			],
			widgets: Object.fromEntries(charts.map((c) => [c.id, c.widget])),
			controls: [],
			scope: { bySource: {} },
		} satisfies Doc;
		const tiles = charts.map((c) => tileOf(c.id, c.stored));
		const board = document.createElement("div");
		document.body.append(board);
		const root = createRoot(board);
		// React's test mode, so `act` waits for the dashboard to draw.
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		act(() => {
			root.render(
				<DashboardsProvider
					client={createDashboardsClient({
						fetch: () => Promise.reject(new Error("No requests.")),
					})}
					renderers={CHARTS_RENDERERS}
					locale="en-US"
					dashboards={{
						same: { id: "same", version: 1, document: doc, can: { edit: false, manage: false } },
					}}
					tiles={{ same: tiles }}
				>
					<Dashboard id="same" header={false} drill={false} />
				</DashboardsProvider>,
			);
		});
		const drawn = (within: ParentNode, selector: (id: string) => string) =>
			Object.fromEntries(charts.map((c) => [c.id, bodyOf(within.querySelector(selector(c.id)))]));
		const onPage = drawn(document, (id) => `#${id} [data-dd="drawn"] .dd-tile`);
		expect(onPage).toEqual(drawn(board, (id) => `.dd-tile[data-widget="${id}"]`));
		expect(Object.values(onPage)).not.toContain("missing");
		act(() => {
			root.unmount();
		});
	});
});
