// @vitest-environment node
import * as fc from "fast-check";
import { parse } from "parse5";
import { describe, expect, it } from "vitest";
import { unfillPage } from "../src/fill/fill";
import { readPage } from "../src/fill/html";
import { mapPageQueries, pageWidgetScripts } from "../src/fill/index";
import { scriptJson } from "../src/format";
import { answerOf, BAR, chart, fakeAsk, fill, pageOf, value } from "../test/fixture";

// Laws of the filling step (spec section 6): it changes nothing outside the data elements and
// the runtime script; filling again with the same answers gives the same bytes; taking the
// answers out again gives the page back; and no answer can end its script or add an element.

/** Text a page may hold around its elements: plain words and markup that is no data element. */
const prose = fc.constantFrom(
	"<p>Plain words.</p>",
	"<p>Café — résumé \u{1F600}</p>",
	"<!-- a comment -->",
	'<section id="s"><h2>Heading</h2></section>',
	"\r\n",
	"\n\n",
	"<p>a &amp; b &lt; c</p>",
);
const element = fc
	.constantFrom("a", "b", "c")
	.chain((id) => fc.constantFrom(chart(`chart-${id}`), value(`value-${id}`)));
/** An unfilled page: prose and data elements in any order, ids unique. */
const page = fc
	.array(fc.oneof(prose, element), { maxLength: 6 })
	.map((parts) => {
		const seen = new Set<string>();
		return parts.filter((p) => {
			const id = /id="([^"]+)"/u.exec(p)?.[1];
			if (id === undefined || (!p.startsWith("<dd-") && !p.includes("<dd-"))) return true;
			if (seen.has(id)) return false;
			seen.add(id);
			return true;
		});
	})
	.map((parts) => pageOf(parts.join("\n")));

describe("editing a page's questions", () => {
	it("keeps every byte when only object key order changes", () => {
		fc.assert(
			fc.property(page, (html) => {
				const result = mapPageQueries(html, (query) =>
					Object.fromEntries(Object.entries(query).toReversed()),
				);
				expect(result.html).toBe(html);
			}),
		);
	});

	it("edits only direct, complete JSON scripts and keeps invalid ones for the checker", () => {
		const untouched = `${chart("other")}<template>${value("hidden")}</template>`;
		const nested = `<dd-chart id="outer">${value("nested")}</dd-chart>`;
		const broken =
			'<dd-chart><script data-dd="widget" type="application/json">{</script></dd-chart>';
		const open =
			'<dd-value><script data-dd="widget" type="application/json">{"queries":{"main":{}}}';
		const raw = '{"queries":{"main":{"n":1},"prior":{"n":2},"bad":null}}';
		const edited = '{"queries":{"main":{"n":1},"prior":{"n":3},"bad":null}}';
		const before = `📊\r\n${untouched}${nested}${broken}<dd-value id="v"><script type=" APPLICATION/JSON " data-dd=widget>`;
		const after = `</script  ></dd-value>${open}`;
		const result = mapPageQueries(before + raw + after, (query, label, name) =>
			label === "v" && name === "prior" ? { n: 3 } : query,
		);
		expect(result).toEqual({ html: `${before}\n${edited}\n${after}`, widgetCount: 2 });
	});

	it("reads script text for inspection even when the script cannot be edited", () => {
		const html = '<svg><dd-value><script data-dd="widget"><g>broken</g></script></dd-value></svg>';
		expect(pageWidgetScripts(html)).toMatchObject([
			{ tag: "dd-value", label: "dd-value#1", text: "broken", isJson: false },
		]);
		expect(mapPageQueries(html, () => ({}))).toEqual({ html, widgetCount: 0 });
	});
});

describe("law: the filling step changes only what it owns", () => {
	it("gives back a page with every answer taken out again, byte for byte", async () => {
		await fc.assert(
			fc.asyncProperty(page, async (html) => {
				const filled = await fill(html);
				expect(filled.issues.filter((i) => i.severity === "error")).toEqual([]);
				expect(unfillPage(filled.html)).toBe(html);
			}),
			{ numRuns: 60 },
		);
	});

	it("fills a filled page to the same bytes when the answers are the same", async () => {
		await fc.assert(
			fc.asyncProperty(page, fc.constantFrom("cdn", "inline"), async (html, runtime) => {
				const once = await fill(html, fakeAsk(), runtime);
				const twice = await fill(once.html, fakeAsk(), runtime);
				expect(twice.html).toBe(once.html);
			}),
			{ numRuns: 60 },
		);
	});

	it("gives back a page with no data elements as it was", async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(prose, { maxLength: 5 }), async (parts) => {
				const html = pageOf(parts.join(""));
				expect((await fill(html)).html).toBe(html);
			}),
		);
	});
});

/** Every element of a parsed page, by tag name, in order. */
function tags(html: string): string[] {
	const out: string[] = [];
	const walk = (node: object) => {
		if ("tagName" in node && typeof node.tagName === "string") out.push(node.tagName);
		if ("childNodes" in node && Array.isArray(node.childNodes))
			for (const child of node.childNodes as object[]) walk(child);
	};
	walk(parse(html));
	return out;
}

/** Strings a hostile or unlucky source could put in a label, a title or a value. */
const hostile = fc.oneof(
	fc.string(),
	fc.constantFrom(
		"</script>",
		"<!--",
		"<script>",
		"</dd-chart>",
		"]]>",
		"  ",
		"&amp;",
		"</figure><p>",
	),
	fc
		.tuple(fc.string(), fc.constantFrom("</script>", "<!--", "</SCRIPT ", "</script"), fc.string())
		.map((p) => p.join("")),
);

describe("law: an answer can neither end its script nor add an element", () => {
	it("writes a mapped query without ending its script or changing other elements", () => {
		fc.assert(
			fc.property(hostile, (source) => {
				const html = pageOf(chart("edit"));
				const result = mapPageQueries(html, (query) => ({ ...query, source }));
				expect(tags(result.html)).toEqual(tags(html));
				const widgets = pageWidgetScripts(result.html).map(({ text }): unknown => JSON.parse(text));
				expect(widgets).toMatchObject([{ queries: { main: { source } } }]);
			}),
		);
	});

	it("parses back to the same answers, with the same elements as any other answer gives", async () => {
		await fc.assert(
			fc.asyncProperty(hostile, hostile, hostile, async (title, label, cell) => {
				const widget = { ...BAR, title };
				// The widget is the author's; written as the page format writes JSON, so the page parses.
				const script = `<script type="application/json" data-dd="widget">${scriptJson(widget)}</script>`;
				const html = pageOf(`<dd-chart id="c">${script}</dd-chart>`);
				const answer = answerOf([[cell, 1]], { dimension: label, measure: label });
				const filled = await fill(html, fakeAsk({ answer: () => answer }));
				const plain = await fill(html, fakeAsk({ answer: () => answerOf([["x", 1]]) }));
				expect(tags(filled.html)).toEqual(tags(plain.html));
				const stored = readPage(filled.html).elements[0]?.answer?.text ?? "";
				const main = (JSON.parse(stored) as { main: { rows: unknown; columns: unknown } }).main;
				expect(main.rows).toEqual(answer.rows);
				expect(main.columns).toEqual(answer.columns);
			}),
			{ numRuns: 150 },
		);
	});
});
