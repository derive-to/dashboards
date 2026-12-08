import { afterEach, describe, expect, it, vi } from "vitest";
import { hostLook } from "../src/look";

// A host's look, read off its own page for a framed data page, which shares no stylesheet
// with it.

const sheet = (css: string) => {
	const style = document.createElement("style");
	style.textContent = css;
	document.head.append(style);
};

/** A DOM that computes each custom property to the value given for it, whatever a browser would. */
const computing = (worn: ReadonlyMap<string, string>) => () => ({
	getPropertyValue: (name: string) => worn.get(name) ?? "",
});

/** The same, and one that lists each property in its computed style, as a browser lists them. */
const listing = (worn: ReadonlyMap<string, string>) => () => ({
	...computing(worn)(),
	length: worn.size,
	item: (i: number) => [...worn.keys()][i] ?? "",
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const style of document.head.querySelectorAll("style")) style.remove();
	document.documentElement.removeAttribute("style");
});

describe("hostLook", () => {
	it("carries each kit token that has a value, and the protocol's names for the frame's own parts", () => {
		sheet(
			`:root { --dd-bg: #101014; --dd-ink: #fafafa; --dd-series-1: #f0f; --other: 1px }
			:root { --dd-primary: #7c5cff; --dd-accent: #79a2fd }
			.tile { --dd-rows: 3 }`,
		);
		const look = hostLook("dark");
		expect(look.theme).toBe("dark");
		// The ring is the kit's focus ring, which is its accent.
		expect(look.styles.variables).toEqual({
			"--color-background-primary": "#101014",
			"--color-text-primary": "#fafafa",
			"--color-ring-primary": "#79a2fd",
		});
		expect(look.styles.css.fonts).toBe(
			":root{--dd-accent:#79a2fd;--dd-bg:#101014;--dd-ink:#fafafa;--dd-primary:#7c5cff;--dd-series-1:#f0f}",
		);
	});

	it("carries a token set on the element itself, as a theme picker sets it", () => {
		sheet(`:root { --dd-bg: white }`);
		document.documentElement.style.setProperty("--dd-series-1", "#00aaff");
		expect(hostLook("dark").styles.css.fonts).toBe(":root{--dd-bg:white;--dd-series-1:#00aaff}");
		const admin = document.createElement("div");
		admin.style.setProperty("--dd-warn", "#f90");
		document.body.append(admin);
		expect(hostLook("dark", admin).styles.css.fonts).toContain("--dd-warn:#f90");
		admin.remove();
	});

	it("carries a token a stylesheet adopted by a script declares", () => {
		const adopted = new CSSStyleSheet();
		adopted.replaceSync(`:root { --dd-good: #0a0 }`);
		document.adoptedStyleSheets = [adopted];
		expect(hostLook("light").styles.css.fonts).toBe(":root{--dd-good:#0a0}");
		document.adoptedStyleSheets = [];
	});

	it("carries a token declared in a stylesheet another one imports", () => {
		// A DOM that loads no `@import`: the rule and its sheet are as a browser has them.
		const tokens = { length: 1, item: () => "--dd-imported" };
		const imported = { cssRules: [{ style: tokens }] };
		vi.spyOn(document, "styleSheets", "get").mockReturnValue(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stylesheet whose one rule is an import, as far as the look reads one
			[{ cssRules: [{ styleSheet: imported }] }] as unknown as StyleSheetList,
		);
		vi.stubGlobal("getComputedStyle", computing(new Map([["--dd-imported", "teal"]])));
		expect(hostLook("light").styles.css.fonts).toBe(":root{--dd-imported:teal}");
	});

	it("carries a token its stylesheet does not let a page read, where the computed style lists it", () => {
		// A stylesheet from another origin: its rules throw, and a browser still lists what applies.
		const closed = {
			get cssRules(): never {
				throw new DOMException("Not allowed", "SecurityError");
			},
		};
		vi.spyOn(document, "styleSheets", "get").mockReturnValue(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stylesheet that may not be read, as far as the look reads one
			[closed] as unknown as StyleSheetList,
		);
		const worn = new Map([
			["--dd-bg", "#101014"],
			["--dd-series-1", "#f0f"],
			["--other", "1px"],
		]);
		vi.stubGlobal("getComputedStyle", listing(worn));
		expect(hostLook("dark").styles.css.fonts).toBe(":root{--dd-bg:#101014;--dd-series-1:#f0f}");
	});

	it("leaves out a value that would end the rule it is carried in", () => {
		// No browser computes a custom property to such a value; this is a DOM that does.
		sheet(`:root { --dd-bg: x; --dd-ink: x; --dd-line: x }`);
		const worn = new Map([
			["--dd-bg", "red}body{display:none}"],
			["--dd-ink", "black;color:red"],
			["--dd-line", "#ddd"],
		]);
		vi.stubGlobal("getComputedStyle", computing(worn));
		const look = hostLook("light");
		expect(look.styles.css.fonts).toBe(":root{--dd-line:#ddd}");
		expect(look.styles.variables).toEqual({ "--color-border-primary": "#ddd" });
	});

	it("is the theme alone where there is no document to read, as a page drawn on a server", () => {
		// oxlint-disable-next-line unicorn/no-useless-undefined -- the global is to be undefined, as it is on a server
		vi.stubGlobal("document", undefined);
		expect(hostLook("dark")).toEqual({
			theme: "dark",
			styles: { variables: {}, css: { fonts: ":root{}" } },
		});
	});

	it("reads the look an element wears, where a host scopes its look to a part of its page", () => {
		sheet(`:root { --dd-bg: white } .admin { --dd-bg: #222 }`);
		const admin = document.createElement("div");
		admin.className = "admin";
		document.body.append(admin);
		expect(hostLook("dark", admin).styles.variables["--color-background-primary"]).toBe("#222");
		expect(hostLook("light").styles.variables["--color-background-primary"]).toBe("white");
		admin.remove();
	});

	it("carries nothing where the page has no look of its own", () => {
		expect(hostLook("light")).toEqual({
			theme: "light",
			styles: { variables: {}, css: { fonts: ":root{}" } },
		});
	});
});
