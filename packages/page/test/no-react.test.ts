import { expect, it, vi } from "vitest";

// Filling a page is a step an agent runs in Node (`npx derive-dashboards page fill`), where
// React is often not installed. The filling step reads the React kit's number writers and
// nothing else of it, so it must load no React: each of these throws if anything loads it.
vi.mock("react", () => {
	throw new Error("The filling step loaded react.");
});
vi.mock("react/jsx-runtime", () => {
	throw new Error("The filling step loaded react/jsx-runtime.");
});
vi.mock("react-dom", () => {
	throw new Error("The filling step loaded react-dom.");
});
vi.mock("react-dom/client", () => {
	throw new Error("The filling step loaded react-dom/client.");
});

it("checks and fills a page with no React loaded", async () => {
	const fill = await import("../src/fill/index");
	expect(Object.keys(fill).toSorted()).toEqual([
		"answerPage",
		"checkPage",
		"fillPage",
		"issueLine",
		"mapPageQueries",
		"pageWidgetScripts",
		"unfillPage",
	]);
});

it("builds the open-artifact plugin with no React loaded", async () => {
	const plugin = await import("../src/open-artifact/index");
	expect(Object.keys(plugin)).toEqual(["dataPages"]);
});
