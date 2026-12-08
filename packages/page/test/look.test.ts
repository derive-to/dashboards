import { afterEach, describe, expect, it } from "vitest";
import { hostLook } from "../src/look";

// A host's look, read off its own page for a framed data page, which shares no stylesheet
// with it.

const sheet = (css: string) => {
	const style = document.createElement("style");
	style.textContent = css;
	document.head.append(style);
};

afterEach(() => {
	for (const style of document.head.querySelectorAll("style")) style.remove();
});

describe("hostLook", () => {
	it("carries each kit token that has a value, and the protocol's names for the frame's own parts", () => {
		sheet(
			`:root { --dd-bg: #101014; --dd-ink: #fafafa; --dd-series-1: #f0f; --other: 1px }
			:root { --dd-primary: #7c5cff }
			.tile { --dd-rows: 3 }`,
		);
		const look = hostLook("dark");
		expect(look.theme).toBe("dark");
		expect(look.styles.variables).toEqual({
			"--color-background-primary": "#101014",
			"--color-text-primary": "#fafafa",
			"--color-ring-primary": "#7c5cff",
		});
		expect(look.styles.css.fonts).toBe(
			":root{--dd-bg:#101014;--dd-ink:#fafafa;--dd-primary:#7c5cff;--dd-series-1:#f0f}",
		);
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
