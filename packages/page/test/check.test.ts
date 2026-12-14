// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Ask } from "../src/fill/ask";
import { checkPage } from "../src/fill/check";
import { mapPageQueries } from "../src/fill/index";
import { issueLine } from "../src/fill/issues";
import {
	answerOf,
	BAR,
	chart,
	fakeAsk,
	fill,
	fillFrom,
	NUMBER,
	pageOf,
	value,
	WRITTEN,
	WRITTEN_IN_FULL,
	widgetScript,
} from "./fixture";

const codes = async (body: string, ask = fakeAsk()) =>
	(await checkPage(pageOf(body), ask)).map((i) => [i.id, i.code, i.path.join(".")]);

describe("checkPage: one case per rule", () => {
	it.each([
		[
			"an element with no id",
			`<dd-chart>${widgetScript(BAR)}</dd-chart>`,
			[["dd-chart on line 9", "ID_MISSING", ""]],
		],
		[
			"an id with a space",
			`<dd-chart id="a b">${widgetScript(BAR)}</dd-chart>`,
			[["a b", "ID_INVALID", ""]],
		],
		["an id used twice", `${chart("a")}<p id="a">x</p>`, [["a", "ID_DUPLICATE", ""]]],
		["no widget", `<dd-chart id="a"></dd-chart>`, [["a", "WIDGET_MISSING", ""]]],
		[
			"two widgets",
			`<dd-chart id="a">${widgetScript(BAR)}${widgetScript(BAR)}</dd-chart>`,
			[["a", "WIDGET_MISSING", ""]],
		],
		[
			"a widget that is not JSON",
			`<dd-chart id="a"><script type="application/json" data-dd="widget">{ kind: </script></dd-chart>`,
			[["a", "WIDGET_JSON", ""]],
		],
		["a value whose widget is no number", value("v", BAR), [["v", "VALUE_NOT_NUMBER", "kind"]]],
		[
			"a value with a later version's attribute",
			`<p><dd-value id="v" of="chart">${widgetScript(NUMBER)}</dd-value></p>`,
			[["v", "VALUE_ATTRIBUTE", ""]],
		],
		[
			"a widget script a browser would run: no JSON type",
			`<dd-chart id="a"><script data-dd="widget">${JSON.stringify(BAR)}</script></dd-chart>`,
			[["a", "WIDGET_TYPE", ""]],
		],
		[
			"a kind the page script does not draw",
			chart("a", { ...BAR, kind: "barr" }),
			[["a", "KIND_UNKNOWN", "kind"]],
		],
		[
			"a list of its records in place: they are read as the page opens, which a page never does",
			chart("a", { ...BAR, kind: "list", display: { records: true } }),
			[["a", "RECORDS_ON_PAGE", "display.records"]],
		],
		[
			"an option that names no value of the query",
			value("v", { ...NUMBER, display: { value: "m" } }),
			[["v", "DISPLAY_INVALID", "display.value"]],
		],
		[
			"an option its kind does not take",
			chart("a", { ...BAR, display: { stakced: true } }),
			[["a", "DISPLAY_INVALID", "display.stakced"]],
		],
		[
			"a working block that is none of its three",
			`<dd-chart id="a" working="shut">${widgetScript(BAR)}</dd-chart>`,
			[["a", "WORKING_INVALID", ""]],
		],
	])("%s", async (_name, body, expected) => {
		expect(await codes(body)).toEqual(expected);
	});

	it("still refuses reserved query names after mapping the queries", async () => {
		const queries = { ...BAR.queries, ["__proto__"]: BAR.queries.main };
		const page = chart("c", { ...BAR, queries });
		const edited = mapPageQueries(page, (query) => ({ ...query, total: true }));
		expect(await codes(edited.html)).toEqual([["c", "DOCUMENT_INVALID", "queries.__proto__"]]);
	});

	it("a widget the schema refuses, by its path", async () => {
		const measures = [{ id: "n", measur: "task.count" }];
		const widget = { ...BAR, queries: { main: { ...BAR.queries.main, measures } } };
		const found = await codes(`<dd-chart id="a">${widgetScript(widget)}</dd-chart>`);
		expect(found.length).toBeGreaterThan(0);
		expect(found.map(([, code, path]) => [code, path?.slice(0, 23)])).toEqual(
			found.map(() => ["DOCUMENT_INVALID", "queries.main.measures.0"]),
		);
	});

	it("names what the endpoint refuses by the query's path, in the endpoint's words", async () => {
		const ask = fakeAsk({
			issues: () => [
				{
					code: "QUERY_REFERENCE",
					message: 'There is no measure "task.cuont". Did you mean "task.count"?',
					path: ["measures", 0, "measure"],
				},
			],
		});
		const issues = await checkPage(pageOf(chart("a")), ask);
		expect(issues.map((i) => issueLine(i))).toEqual([
			'a queries.main.measures.0.measure: QUERY_REFERENCE There is no measure "task.cuont". Did you mean "task.count"?',
		]);
	});

	it("says what a failed call said, with its code, and runs nothing", async () => {
		const asked: string[] = [];
		const refused = Object.assign(new Error("Sign in first."), { code: "UNAUTHORIZED" });
		const ask = (path: string) => {
			asked.push(path);
			return Promise.reject(refused);
		};
		expect(await codes(chart("a"), ask)).toEqual([["a", "UNAUTHORIZED", "queries.main"]]);
		expect(asked).toEqual(["/query/validate"]);
	});

	it("does not pass a page when the answer about a query is no list of issues", async () => {
		const ask: Ask = () => Promise.resolve({ signedIn: false });
		expect((await checkPage(pageOf(chart("a")), ask)).map((i) => issueLine(i))).toEqual([
			"a queries.main: VALIDATE_INVALID /query/validate did not answer with a list of issues. Check that the call reaches the dashboards handler.",
		]);
	});

	it("asks about a long page's queries a few at a time", async () => {
		let now = 0;
		let most = 0;
		const ask: Ask = async () => {
			now += 1;
			most = Math.max(most, now);
			await new Promise<void>((done) => {
				setTimeout(done, 1);
			});
			now -= 1;
			return { issues: [] };
		};
		const body = Array.from({ length: 30 }, (_, i) => chart(`c${String(i)}`)).join("\n");
		expect(await checkPage(pageOf(body), ask)).toEqual([]);
		expect(most).toBe(8);
	});

	it("refuses a page whose lang is no language tag: its numbers are written in it", async () => {
		const page = pageOf(chart("a")).replace('lang="en-US"', 'lang="en_US"');
		expect((await checkPage(page, fakeAsk())).map((i) => issueLine(i))).toEqual([
			'page: LANG_INVALID The page\'s lang "en_US" is not a language tag, such as en-US: numbers and dates are written in it.',
		]);
	});

	it("passes a right page with no issue", async () => {
		expect(await codes(`${chart("a")}${value("b")}`)).toEqual([]);
	});
});

/** An endpoint whose batch answers the first query with nothing an answer is, and refuses the second. */
const failingBatch = (path: string, body: unknown) =>
	path === "/query/batch"
		? Promise.resolve([
				{ i: 0, ok: true, result: {} },
				{ i: 1, ok: false, error: { code: "QUERY_TIMEOUT", message: "Too slow." } },
				{ done: true },
			])
		: fakeAsk()(path, body);

describe("fillPage refuses a page whole", () => {
	it("gives back the page as it was when a check fails", async () => {
		const html = pageOf(`${chart("a")}${value("b", BAR)}`);
		const filled = await fill(html);
		expect(filled.html).toBe(html);
		expect([filled.charts, filled.values]).toEqual([0, 0]);
	});

	it("gives back the page as it was when a query fails to run", async () => {
		const html = pageOf(`${chart("a")}${chart("b")}`);
		const filled = await fill(html, failingBatch);
		expect(filled.html).toBe(html);
		expect(filled.issues.map((i) => [i.id, i.code])).toEqual([
			["a", "ANSWER_INVALID"],
			["b", "QUERY_TIMEOUT"],
		]);
	});
});

describe("fillPage writes", () => {
	it("each value's headline, each chart's fallback and the runtime tag, from the endpoint's origin", async () => {
		const filled = await fill(pageOf(`${value("v")}${chart("c")}`));
		expect([filled.charts, filled.values]).toEqual([1, 1]);
		expect(filled.html).toContain('<dd-value id="v">');
		expect(filled.html).toMatch(/<\/script>3<\/dd-value>/u);
		expect(filled.html).toContain("<figcaption>Tasks by status</figcaption>");
		expect(filled.html).toContain("<tr><td>open</td><td>3</td></tr>");
		expect(filled.html).toContain('"endpoint":"https://app.example.com"');
		expect(filled.html).toContain(
			'<script src="https://cdn.jsdelivr.net/npm/derive-dashboards@9.9.9/dist/page/page.global.js" defer></script></head>',
		);
	});

	// A widget's query may leave out its kind and every id, and give its filters as a list
	// (`writtenQuery`): the page is checked, asked about and filled as the one written in full.
	it("a chart whose query is written as a question, as the same chart written in full", async () => {
		const run = async (widget: unknown) => {
			const queries: unknown[] = [];
			const ask = fakeAsk({
				answer: (query) => {
					queries.push(query);
					return answerOf([["open", 3]]);
				},
			});
			const filled = await fill(pageOf(chart("c", widget)), ask);
			return { queries, issues: filled.issues, html: filled.html };
		};
		const [written, full] = [await run(WRITTEN), await run(WRITTEN_IN_FULL)];
		expect(written.issues).toEqual([]);
		expect(written.queries).toEqual(full.queries);
		expect(written.queries).toHaveLength(1);
		// The widget stays as its author wrote it; everything filled in beside it is the same.
		expect(written.html).toContain(widgetScript(WRITTEN));
		expect(written.html.replace(widgetScript(WRITTEN), widgetScript(WRITTEN_IN_FULL))).toBe(
			full.html,
		);
	});

	it.each([
		["https://user:key@app.example.com/api?token=secret", "https://app.example.com"],
		["app.example.com/api/dashboards?token=secret", "app.example.com"],
		["localhost:4317/api/dashboards", "localhost:4317"],
		["the staging server", "the staging server"],
		["  ", "this server"],
	])("names where it read from by %s as no more than its origin", async (endpoint, shown) => {
		const filled = await fillFrom(pageOf(chart("c")), endpoint);
		expect(filled.html).toContain(`"endpoint":${JSON.stringify(shown)}`);
		expect(filled.html).not.toContain("secret");
	});

	it("moves a CDN tag to its own version and keeps its other attributes", async () => {
		const tag =
			'<script async data-x="1" src="https://unpkg.com/derive-dashboards@0.1.0/dist/page/page.global.js"></script>';
		const filled = await fill(pageOf(`${tag}${chart("c")}`));
		expect(filled.html).toContain(
			'<script async data-x="1" src="https://unpkg.com/derive-dashboards@9.9.9/dist/page/page.global.js"></script>',
		);
	});

	it("gives a CDN tag that names no version the version that filled the page, and adds no second tag", async () => {
		const tag =
			'<script defer src="https://cdn.jsdelivr.net/npm/derive-dashboards/dist/page/page.global.js"></script>';
		const filled = await fill(pageOf(`${tag}${chart("c")}`));
		expect(filled.html).toContain(
			'<script defer src="https://cdn.jsdelivr.net/npm/derive-dashboards@9.9.9/dist/page/page.global.js"></script>',
		);
		expect(filled.html.split("page.global.js")).toHaveLength(2);
	});

	it("leaves a tag with an integrity hash at the version it has, and says so", async () => {
		const tag = (version: string) =>
			`<script src="/vendor/derive-dashboards@${version}/dist/page/page.global.js" integrity="sha384-x" defer></script>`;
		const [old, same] = await Promise.all([
			fill(pageOf(`${tag("0.1.0")}${chart("c")}`)),
			fill(pageOf(`${tag("9.9.9")}${chart("c")}`)),
		]);
		expect(old.html).toContain(tag("0.1.0"));
		expect(old.issues.map((i) => issueLine(i))).toEqual([
			"page: warning RUNTIME_PINNED The page script tag has an integrity hash, so it stays at 0.1.0; the answers were read by 9.9.9. To move it, change its version and its hash together.",
		]);
		expect([same.html.includes(tag("9.9.9")), same.issues]).toEqual([true, []]);
	});

	it("leaves a tag with an integrity hash that names no version as written, and says so", async () => {
		const tag =
			'<script src="https://cdn.jsdelivr.net/npm/derive-dashboards/dist/page/page.global.js" integrity="sha384-x" crossorigin="anonymous" defer></script>';
		const filled = await fill(pageOf(`${tag}${chart("c")}`));
		expect(filled.html).toContain(tag);
		expect(filled.html.split("page.global.js")).toHaveLength(2);
		expect(filled.issues.map((i) => issueLine(i))).toEqual([
			"page: warning RUNTIME_PINNED The page script tag has an integrity hash, so it stays as written, naming no version; the answers were read by 9.9.9. To move it, change its version and its hash together.",
		]);
	});

	it("writes the page script into the page, whole, when asked", async () => {
		const filled = await fill(pageOf(chart("c")), fakeAsk(), "inline");
		const data = Buffer.from("/* the page script */").toString("base64");
		expect(filled.html).toContain(
			`<script data-dd="runtime" src="data:text/javascript;base64,${data}" defer></script>`,
		);
	});

	it("leaves the page with no script tag when its host loads the script, and takes out one that is there", async () => {
		const tag =
			'<script src="https://cdn.jsdelivr.net/npm/derive-dashboards@0.1.0/dist/page/page.global.js" defer></script>';
		const [bare, tagged] = await Promise.all([
			fill(pageOf(chart("c")), fakeAsk(), "none"),
			fill(pageOf(`${tag}${chart("c")}`), fakeAsk(), "none"),
		]);
		expect([bare.html.includes("page.global.js"), tagged.html.includes("page.global.js")]).toEqual([
			false,
			false,
		]);
		expect(bare.html).toContain('data-dd="answer"');
		expect([bare.issues, tagged.issues]).toEqual([[], []]);
	});

	it("lists the first 50 rows and counts the rest", async () => {
		const rows = Array.from({ length: 53 }, (_v, i) => [`r${String(i)}`, i] as const);
		const filled = await fill(pageOf(chart("c")), fakeAsk({ answer: () => answerOf(rows) }));
		expect(filled.html.match(/<tr><td>/gu)).toHaveLength(50);
		expect(filled.html).toContain("<p>and 3 more</p>");
	});
});
