import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Change } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
		expect(placeOf({ x: 3, y: 0, w: 3, h: 2 })).toEqual({
			"--dd-at-column": "4 / span 3",
			"--dd-at-row": "1 / span 2",
			"--dd-at-rows": "2",
		});
		expect(theme).toContain("grid-column: var(--dd-at-column, auto);");
		const phone = theme.slice(theme.indexOf("@media (max-width: 720px)"));
		expect(phone).toMatch(/\.dd-cell \{\s+grid-column: 1 \/ -1;/u);
	});
});

describe("titles", () => {
	it("end in an ellipsis before the badge and buttons, keeping a few letters", () => {
		expect(rule(".dd-tile-title")).toContain("text-overflow: ellipsis");
		expect(rule(".dd-tile-title")).toMatch(/min-width: min\(\d+ch, 100%\)/u);
		expect(rule(".dd-tile-header")).toContain("flex-wrap: wrap");
	});

	it("keep a dashboard's name whole: the filters and buttons move under it, and it is cut only at the page's width", () => {
		expect(rule(".dd-title")).toContain("text-overflow: ellipsis");
		expect(rule(".dd-title")).toMatch(/flex: 1 0 auto;\s+max-width: 100%;/u);
		expect(rule(".dd-header-row")).toContain("flex-wrap: wrap");
		expect(rule(".dd-header-controls")).toContain("max-width: 100%");
	});
});

describe("a dashboard that is read", () => {
	// The sheet's ground is the surface and each cell rules its own edge, so a place the layout
	// leaves without a tile is bare sheet, never a block in the rule's colour.
	it("joins its tiles as one sheet only where the host has not asked for cards, and never while editing", () => {
		const sheet = '.dd-dashboard[data-editing="false"][data-tiles="sheet"] .dd-grid';
		expect(rule(sheet)).toMatch(/gap: 1px;\s+background: var\(--dd-surface\);/u);
		expect(rule(`${sheet} .dd-cell`)).toContain("box-shadow: 0 0 0 1px var(--dd-line);");
		expect(rule(`${sheet} .dd-tile`)).toMatch(/border: 0;\s+border-radius: 0;/u);
		expect(rule('.dd-dashboard[data-editing="false"] .dd-grid')).toBe("");
	});
});

describe("a row's height while a dashboard is read", () => {
	const wide = media("(min-width: 721px)").join("");
	const reading = '.dd-dashboard[data-editing="false"]';

	it("comes from its tiles: each asks for the rows it was given, whatever is in it", () => {
		expect(wide).toMatch(/\.dd-grid \{\s+grid-auto-rows: auto;/u);
		const cell = wide.slice(wide.indexOf(`${reading} .dd-cell {`));
		const asked = cell.slice(0, cell.indexOf("}")).replaceAll(/\s+/gu, " ");
		expect(asked).toContain("contain: size;");
		expect(asked).toContain(
			"min-height: calc( var(--dd-at-rows, 1) * (var(--dd-track) + var(--dd-between)) - var(--dd-between) );",
		);
	});

	it("lets a number ask only for its own lines, with a floor so its row does not jump when it loads", () => {
		const number = wide.slice(wide.indexOf(`${reading} .dd-cell[data-kind="number"] {`));
		expect(number.slice(0, number.indexOf("}"))).toMatch(/contain: none;\s+min-height: \d+px;/u);
	});

	it("is the grid's own while editing, where a drag is measured in rows", () => {
		expect(rule(".dd-grid")).toContain("grid-auto-rows: var(--dd-track);");
		expect(theme).not.toMatch(/data-editing="true"\][^{]*\{[^}]*grid-auto-rows/u);
	});
});

describe("a number tile's large value", () => {
	it("is sized by its tile's width and its own length, so a long amount is set smaller before it is cut", () => {
		expect(rule(".dd-number-value")).toContain(
			"font-size: clamp(14px, min(16cqi, calc(100cqi / (var(--dd-chars, 8) * 0.6))), 38px);",
		);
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
		const row = await screen.findByRole("link", { name: "Ops" });
		expect(row.getAttribute("href")).toBe("/d/d1");
		expect(screen.getByRole("link", { name: "Plans" })).toHaveProperty("textContent", "PlansDraft");
		expect(screen.queryByRole("button", { name: "Copy link to Plans" })).toBeNull();
		const copy = screen.getByRole("button", { name: "Copy link to Ops" });
		expect(row.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(rule(".dd-list-copy")).toContain("white-space: nowrap");
	});

	it("never sizes Copy link like its row, so the row takes its own clicks", async () => {
		const client = {
			...fakeClient([]),
			listDashboards: () =>
				Promise.resolve({
					dashboards: [{ id: "d1", title: "Ops", version: 1 }],
					can: { create: false },
				}),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList onOpen={() => {}} linkFor={(id) => `/d/${id}`} />
			</DashboardsProvider>,
		);
		const copy = await screen.findByRole("button", { name: "Copy link to Ops" });
		// Every rule that stretches an element across its row (a row's own width, a transparent
		// background, no border) must miss Copy link: stretched and invisible, it covered the row.
		const stretching = [...theme.matchAll(/\n\t([^\n{}@]+) \{([^}]*)\}/gu)]
			.filter((match) => /width: 100%/u.test(String(match[2])))
			.flatMap((match) =>
				String(match[1])
					.split(",")
					.map((one) => one.trim()),
			);
		expect(stretching).toContain(".dd-list-open");
		expect(stretching.filter((selector) => copy.matches(selector))).toEqual([]);
	});

	it("shows each dashboard's description and opens it with a plain click only", async () => {
		const opened: string[] = [];
		const client = {
			...fakeClient([]),
			listDashboards: () =>
				Promise.resolve({
					dashboards: [
						{ id: "default:reading", title: "Reading", description: "Who reads what.", version: 0 },
					],
					can: { create: false },
				}),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList
					onOpen={(id) => {
						opened.push(id);
					}}
					linkFor={(id) => `/d/${id}`}
				/>
			</DashboardsProvider>,
		);
		const row = await screen.findByRole("link", { name: "Reading" });
		expect(row.textContent).toBe("ReadingWho reads what.");
		const describedBy = String(row.getAttribute("aria-describedby"));
		expect(document.querySelector(`#${CSS.escape(describedBy)}`)?.textContent).toBe(
			"Who reads what.",
		);
		fireEvent.click(row, { metaKey: true });
		expect(opened).toEqual([]);
		fireEvent.click(row);
		expect(opened).toEqual(["default:reading"]);
	});
});
