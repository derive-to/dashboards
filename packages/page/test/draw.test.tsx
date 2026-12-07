import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defineDataPage } from "../src/elements";
import { chart, fill, pageOf, value } from "./fixture";

// The page script makes no request, ever, and runs where storage and cookies throw (Derive's
// frame: an opaque origin). Every way out is replaced by a function that throws before the page
// is drawn; the page still draws, and nothing was asked.

const asked: string[] = [];
const refuse = (what: string) =>
	function refused() {
		asked.push(what);
		throw new Error(`${what} is not allowed on a data page.`);
	};
const WAYS_OUT = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"] as const;
const STORES = ["localStorage", "sessionStorage", "indexedDB"] as const;

beforeAll(() => {
	for (const name of WAYS_OUT)
		Object.defineProperty(window, name, { value: refuse(name), configurable: true });
	Object.defineProperty(navigator, "sendBeacon", {
		value: refuse("sendBeacon"),
		configurable: true,
	});
	for (const name of STORES)
		Object.defineProperty(window, name, { get: refuse(name), configurable: true });
	Object.defineProperty(document, "cookie", {
		get: refuse("cookie"),
		set: refuse("cookie"),
		configurable: true,
	});
});
afterAll(() => {
	document.body.innerHTML = "";
});

/** The page's body put in the document, then the elements defined, as the script tag does. */
async function load(body: string) {
	const filled = await fill(pageOf(body));
	expect(filled.issues).toEqual([]);
	const inner = /<body>([\s\S]*)<\/body>/u.exec(filled.html)?.[1] ?? "";
	document.documentElement.lang = "en-US";
	document.body.innerHTML = inner;
	defineDataPage();
}

describe("a filled page in a frame that allows nothing", () => {
	it("draws each chart from its stored answer, with no request and no storage", async () => {
		await load(`${value("v")}${chart("c")}`);
		const drawn = document.querySelector("#c [data-dd=drawn] .dd-tile");
		expect(drawn?.querySelector(".dd-tile-title")?.textContent).toBe("Tasks by status");
		expect(document.querySelector<HTMLElement>("#c figure[data-dd=fallback]")?.hidden).toBe(true);
		expect(document.querySelector("#v")?.getAttribute("title")).toBe(
			"Oct 1 to Oct 31. Fetched Nov 1, 2026, 12:00 PM from https://app.example.com",
		);
		expect(asked).toEqual([]);
	});

	it("follows the reader's light or dark unless the page pins one", () => {
		expect(document.documentElement.dataset["theme"]).toBe("system");
	});

	it("says a chart not yet filled has no data, and never draws it as a zero", () => {
		document.body.insertAdjacentHTML(
			"beforeend",
			`<dd-chart id="later"><script type="application/json" data-dd="widget">${JSON.stringify({ kind: "bar", title: "Later", queries: { main: { kind: "aggregate", source: "task", measures: [] } } })}</script></dd-chart>`,
		);
		const later = document.querySelector("#later [data-dd=drawn]");
		expect(later?.textContent).toBe("No data yet. Run derive-dashboards page fill.");
		expect(later?.querySelector(".dd-tile")).toBeNull();
	});

	it("says a refused answer in the tile's own words for it", () => {
		const refused = {
			main: {
				error: { code: "FORBIDDEN", message: "You may not read tasks." },
				filledAt: "2026-11-01T12:00:00Z",
				endpoint: "https://app.example.com",
			},
		};
		document.body.insertAdjacentHTML(
			"beforeend",
			`<dd-chart id="refused"><script type="application/json" data-dd="widget">${JSON.stringify({ kind: "bar", title: "Refused", queries: { main: { kind: "aggregate", source: "task", measures: [] } } })}</script><script type="application/json" data-dd="answer">${JSON.stringify(refused)}</script></dd-chart>`,
		);
		const tile = document.querySelector("#refused .dd-tile");
		expect(tile?.textContent).toContain("You may not read tasks.");
		expect(document.querySelector("#refused details")).toBeNull();
	});

	it("opens every working block to print, and closes them after", () => {
		const closed = () =>
			[...document.querySelectorAll<HTMLDetailsElement>("details[data-dd=working]")].filter(
				(d) => !d.open,
			).length;
		expect(closed()).toBeGreaterThan(0);
		window.dispatchEvent(new Event("beforeprint"));
		expect(closed()).toBe(0);
		window.dispatchEvent(new Event("afterprint"));
		expect(closed()).toBeGreaterThan(0);
		expect(asked).toEqual([]);
	});
});
