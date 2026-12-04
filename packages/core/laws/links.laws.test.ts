import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { itemLink, linkTemplateIssues } from "../src/query/drill/links";
import { decodeView } from "../src/schema/index";

/**
 * Where a link goes is the host's to say, never an item's or a URL's: an item link stays on the
 * host's site or on the host it names, whatever the item's key holds; and a view read back from a
 * URL can name no key that reaches an object's prototype.
 */

const KEY = ["id", "region"];

/** Templates a host might write that send a person somewhere the host did not name. */
const HOSTILE = [
	"//evil.example/{id}",
	"/\\evil.example/{id}",
	"\\\\evil.example/{id}",
	"///evil.example/{id}",
	"https://{id}",
	"https://{key.region}.example.com/{id}",
	"https://good.example@{id}/x",
	"https:/evil.example/{id}",
	"https:evil.example/{id}",
	"http:///evil.example/{id}",
	"javascript:alert({id})",
	"JaVaScRiPt:alert({id})",
	"data:text/html,{id}",
	"vbscript:msgbox({id})",
	"mailto:{id}@example.com",
	"ftp://files.example.com/{id}",
	"orders/{id}",
	"{id}",
	"",
	"/orders/{nope}",
	"/orders/{key.slug}",
];

/** A character the URL parser drops or reads as a separator: ASCII whitespace and controls. */
const STRIPPED = fc.constantFrom(
	"\t",
	"\n",
	"\r",
	" ",
	"\f",
	"\v",
	"\u0000",
	"\u001F",
	"\u007F",
	"\u00A0",
);

const SAFE = [
	"/orders/{id}",
	"/o/{key.region}/{key.id}?next=javascript:x",
	"https://crm.example.com/o/{id}",
	"HTTP://crm.example.com:8443/o/{id}#{key.region}",
	"https://crm.example.com?id={id}",
	"https://crm.example.com",
];

/** Where a link lands: the host's own site (a path), or the host written in the template. */
function landing(link: string): string {
	if (/^\/(?![/\\])/u.test(link)) return "same site";
	const host = /^https?:\/\/([^/\\?#]+)/iu.exec(link)?.[1];
	return host === undefined ? "nowhere safe" : host.toLowerCase();
}

describe("an item link template", () => {
	it.each(HOSTILE)("refuses %j, which could send a person off the host's own links", (template) => {
		expect(linkTemplateIssues(template, KEY).length).toBeGreaterThan(0);
	});

	it("refuses a template with any whitespace or control character, wherever it is", () => {
		fc.assert(
			fc.property(fc.constantFrom(...SAFE), STRIPPED, fc.nat(), (template, char, at) => {
				const i = at % (template.length + 1);
				const spoiled = `${template.slice(0, i)}${char}${template.slice(i)}`;
				expect(linkTemplateIssues(spoiled, KEY).length).toBeGreaterThan(0);
			}),
		);
	});

	it.each(SAFE)("takes %j", (template) => {
		expect(linkTemplateIssues(template, KEY)).toEqual([]);
	});

	it("takes a key column of any name, and fills it", () => {
		expect(linkTemplateIssues("/orders/{key.order-id}", ["order-id"])).toEqual([]);
		const item = { source: "order", id: "x", key: { "order-id": "o-7" }, values: {} };
		expect(itemLink({ order: "/orders/{key.order-id}" }, item)).toBe("/orders/o-7");
	});

	it("lands where its template says, whatever an item's key holds", () => {
		const value = fc.oneof(
			fc.string(),
			fc.constantFrom("//evil.example", "/\\evil.example", "@evil.example", "javascript:x", ".."),
		);
		fc.assert(
			fc.property(fc.constantFrom(...SAFE), value, value, (template, id, region) => {
				const link = itemLink({ order: template }, { source: "order", id, key: { id, region } });
				const bare = template.replaceAll(/\{[^{}]*\}/gu, "x");
				expect(link === undefined ? undefined : landing(link)).toBe(landing(bare));
			}),
		);
	});
});

describe("a view read back from a URL", () => {
	it.each(["__proto__", "constructor", "prototype"])(
		"leaves out a pick named %s and names it, and no object's prototype changes",
		(id) => {
			const pick = encodeURIComponent(JSON.stringify({ op: "equals", values: ["x"] }));
			const { view, dropped } = decodeView(
				new URLSearchParams(`dd.f.${id}=${pick}&dd.f.ok=${pick}`),
			);
			expect(dropped).toEqual([id]);
			expect(Object.keys(view.picks)).toEqual(["ok"]);
			expect(Object.getPrototypeOf(view.picks)).toBe(Object.prototype);
			expect(Object.hasOwn(view.picks, id)).toBe(false);
			expect(Reflect.get({}, "op")).toBeUndefined();
		},
	);
});
