import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encodeExplore, type Widget } from "../src/index";
import { commandSchema, decodeExplore } from "../src/schema/index";

/**
 * A link to a chart being explored is read back checked, whatever it holds. Any text decodes
 * without throwing, to nothing or to a widget a draft's `widget.add` takes; the first character
 * is the format's version, and text in a version this code does not know is no chart at all.
 * (That every widget the builder makes comes back whole is in the React package's laws.)
 */

const adds = (widget: Widget) =>
	commandSchema.safeParse({
		commandId: "c",
		type: "widget.add",
		tab: "main",
		id: "w",
		widget,
		at: { x: 0, y: 0, w: 6, h: 4 },
	}).success;

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("");
const base64url = fc
	.array(fc.constantFrom(...BASE64URL), { maxLength: 200 })
	.map((c) => c.join(""));

const json = fc.jsonValue({ maxDepth: 4 });
/** Any JSON written as a link writes a chart: what a hand-made or damaged link may hold. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- any JSON stands in for a widget, so the decoder meets what is not one
const asText = (value: unknown) => encodeExplore(value as Widget);

const widget: Widget = {
	kind: "bar",
	title: "Jobs by status",
	queries: {
		main: {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "n", measure: "job.count" }],
			dimensions: [{ id: "s", member: "job.status" }],
		},
	},
};

describe("an explore link", () => {
	it("decodes any text without throwing, to nothing or a widget a draft adds", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.string(),
					fc.string().map((s) => `1${s}`),
					base64url.map((s) => `1${s}`),
					json.map((value) => asText(value)),
				),
				(text) => {
					const read = decodeExplore(text);
					expect(read === undefined || adds(read)).toBe(true);
				},
			),
			{ numRuns: 1000 },
		);
	});

	it("reads text in a version it does not know as no chart", () => {
		fc.assert(
			fc.property(fc.string({ minLength: 1, maxLength: 1 }), (version) => {
				const text = `${version}${encodeExplore(widget).slice(1)}`;
				expect(decodeExplore(text)).toEqual(version === "1" ? widget : undefined);
			}),
		);
	});

	it("is text safe in a URL fragment or a query value as it is", () => {
		const text = encodeExplore(widget);
		expect(text).toMatch(/^[A-Za-z0-9_-]+$/u);
		expect(encodeURIComponent(text)).toBe(text);
	});
});
