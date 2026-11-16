import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Change } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardList, DashboardsProvider, ENGLISH } from "../src/index";
import { placeOf } from "../src/place";
import { ghostPlaces } from "../src/Spaces";
import { fakeClient } from "./fake";

afterEach(cleanup);

// Tests run from the package folder, where the stylesheet sits.
const theme = readFileSync(join(process.cwd(), "theme.css"), "utf8");

/** The first top-level rule whose selector is exactly `selector`, with its declarations. */
function rule(selector: string): string {
	// Every rule sits one tab in, inside `@layer derive-dashboards`.
	const at = theme.indexOf(`\n\t${selector} {`);
	return at === -1 ? "" : theme.slice(at, theme.indexOf("}", at));
}

/** The text of every `@media` block with this query. */
const media = (query: string) =>
	theme
		.split(`@media ${query} {`)
		.slice(1)
		.map((block) => block.slice(0, block.indexOf("\n}")));

const place = (x: number, w: number) => ({ tab: "main", at: { x, y: 0, w, h: 2 } });
const moved = (from: number, fw: number, to: number, tw: number): Change => ({
	kind: "widget.moved",
	widget: "w",
	title: "Hours",
	from: place(from, fw),
	to: place(to, tw),
});

describe("a change of place, in words", () => {
	it("says exactly Moved, Resized, or Moved and resized", () => {
		expect(ENGLISH.change(moved(0, 4, 4, 4))).toBe("Moved “Hours”");
		expect(ENGLISH.change(moved(0, 4, 0, 6))).toBe("Resized “Hours”");
		expect(ENGLISH.change(moved(0, 4, 2, 6))).toBe("Moved and resized “Hours”");
		expect(ENGLISH.undone("widget.move", "Hours", "movedAndResized")).toBe(
			"moved and resized “Hours”",
		);
		expect(ENGLISH.marks.resized).toBe("Resized");
	});
});

describe("a removed tile whose place was taken", () => {
	it("is drawn under the tiles, not dropped", () => {
		const ghost = { widget: "g", title: "Gone", place: place(0, 4) };
		const layout = [{ widget: "a", x: 0, y: 0, w: 8, h: 3 }];
		expect(ghostPlaces(layout, [ghost])).toEqual([
			{ ghost, at: { x: 0, y: 3, w: 4, h: 2 }, inPlace: false },
		]);
		expect(ghostPlaces([], [ghost])).toEqual([{ ghost, at: ghost.place.at, inPlace: true }]);
	});
});

describe("the theme", () => {
	it("is one cascade layer, sized by the drill panel's own width, with no left or right", () => {
		expect(theme).toMatch(/^\/\*[^\n]*\*\/\n@layer derive-dashboards \{\n/u);
		expect(theme.trimEnd().endsWith("}")).toBe(true);
		expect(theme).toContain("@container dd-drill (max-width: 420px)");
		expect(theme).not.toMatch(/^\s+(margin|padding|border)-(left|right)\b|^\s+(left|right):/mu);
	});

	it("places tiles by variables, never inline, so a phone stacks them in one column", () => {
		expect(Object.keys(placeOf({ x: 3, y: 0, w: 3, h: 2 }))).toEqual([
			"--dd-at-column",
			"--dd-at-row",
		]);
		expect(theme).toContain("grid-column: var(--dd-at-column, auto);");
		const phone = theme.slice(theme.indexOf("@media (max-width: 720px)"));
		expect(phone).toMatch(/\.dd-cell \{\s+grid-column: 1 \/ -1;/u);
	});
});

describe("titles", () => {
	it("end in an ellipsis before the badge and buttons, keeping a few letters", () => {
		for (const selector of [".dd-tile-title", ".dd-title"]) {
			expect(rule(selector)).toContain("text-overflow: ellipsis");
			expect(rule(selector)).toMatch(/min-width: min\(\d+ch, 100%\)/u);
		}
		expect(rule(".dd-tile-header")).toContain("flex-wrap: wrap");
	});
});

describe("on a phone or by keyboard", () => {
	it("keeps tile actions reachable: faded only on wide hover screens, never removed", () => {
		const hiding = media("(hover: hover) and (min-width: 721px)").join("");
		expect(hiding).toContain(".dd-tile-actions");
		expect(hiding).toContain("opacity: 0");
		expect(theme).not.toMatch(/\.dd-tile-actions[^{]*\{[^}]*(display: none|visibility: hidden)/u);
	});

	it("pins a compact edit bar to the bottom of the screen", () => {
		const phone = media("(max-width: 720px)").join("");
		const bar = phone.slice(phone.indexOf(".dd-draft-bar {"));
		expect(bar.slice(0, bar.indexOf("}"))).toMatch(/position: fixed;[^}]*bottom: 0;/u);
		expect(phone).toContain(".dd-tile-actions .dd-tile-rows");
	});
});

describe("the dashboard list", () => {
	it("names each row for its dashboard, with Copy link after a published one only", async () => {
		const client = {
			...fakeClient([]),
			listDashboards: () =>
				Promise.resolve({
					dashboards: [
						{ id: "d1", title: "Ops", version: 1 },
						{ id: "d2", title: "Plans", version: 0, unpublished: true as const },
					],
					can: { create: false },
				}),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList onOpen={() => {}} linkFor={(id) => `/d/${id}`} />
			</DashboardsProvider>,
		);
		const row = await screen.findByRole("button", { name: "Ops" });
		expect(screen.getByRole("button", { name: "Plans" })).toHaveProperty(
			"textContent",
			"PlansDraft",
		);
		expect(screen.queryByRole("button", { name: "Copy link to Plans" })).toBeNull();
		const copy = screen.getByRole("button", { name: "Copy link to Ops" });
		expect(row.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(rule(".dd-list-copy")).toContain("white-space: nowrap");
	});
});
