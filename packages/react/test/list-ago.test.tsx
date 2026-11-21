import type { ResultColumn } from "@derive-to/dashboards-core";
import { act, cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agoText } from "../src/ago";
import { ENGLISH, ListTile } from "../src/index";
import { theme } from "./stylesheet";

// A list of what just happened says when in a few words: "41 min. ago", in the reader's
// language, at the end of its row. The time itself is a pointer away.

const NOW = Date.parse("2026-11-20T21:43:00Z");
const MINUTE = 60_000;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("how long ago", () => {
	it.each([
		["inside a minute", 30_000, "now"],
		["a minute", MINUTE, "1 min. ago"],
		["minutes, rounded down", 41.9 * MINUTE, "41 min. ago"],
		["the last minute of an hour", 59.9 * MINUTE, "59 min. ago"],
		["hours", 2.5 * 60 * MINUTE, "2 hr. ago"],
		["the last hour of a day", 23.9 * 60 * MINUTE, "23 hr. ago"],
		["days", 3.2 * 24 * 60 * MINUTE, "3 days ago"],
		["what is to come", -5 * MINUTE, "in 5 min."],
	])("says %s", (_what, before, text) => {
		expect(agoText(NOW - before, NOW, "en-US")).toBe(text);
	});

	it("says nothing from a week away, where a date says more", () => {
		expect(agoText(NOW - 7 * 24 * 60 * MINUTE, NOW, "en-US")).toBeUndefined();
		expect(agoText(NOW + 8 * 24 * 60 * MINUTE, NOW, "en-US")).toBeUndefined();
	});

	it("is written in the reader's language", () => {
		expect(agoText(NOW - 41 * MINUTE, NOW, "de")).toBe("vor 41 Min.");
	});
});

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Who", type: "string" },
	{ id: "d2", role: "dimension", label: "Saved at", type: "time" },
	{ id: "m1", role: "measure", label: "Sessions", type: "int" },
];

const tile = (meta: string) => (
	<ListTile
		messages={ENGLISH}
		locale="en-US"
		timeZone="UTC"
		widget={{ kind: "list", title: "Recent saves", queries: {}, display: { title: "d1", meta } }}
		answer={
			{
				columns,
				rows: [
					["ada@example.com", "2026-11-20T21:02:00.000000Z", 3],
					["bea@example.com", "2026-11-03T08:00:00.000000Z", 1],
				],
			} as never
		}
	/>
);

/** The stylesheet's rules for a narrow list. */
const NARROW = theme.slice(
	theme.indexOf("@container dd-list (max-width: 23rem) {"),
	theme.indexOf(".dd-lines-meta:empty"),
);

const metas = (root: ParentNode) =>
	[...root.querySelectorAll<HTMLElement>(".dd-lines-meta")].map((meta) => ({
		text: meta.textContent,
		title: meta.getAttribute("title"),
		brief: meta.dataset["brief"],
	}));

describe("a list whose rows end in a time", () => {
	it("says how long ago each was, the time itself its title; from a week away, the time as it is", () => {
		const { container } = render(tile("d2"));
		expect(metas(container)).toEqual([
			{ text: "Saved at 41 min. ago", title: "Nov 20, 2026, 9:02 PM", brief: "true" },
			{ text: "Saved at Nov 3, 2026, 8:00 AM", title: null, brief: undefined },
		]);
	});

	it("does not write the time again in the line under the name, where the widget names no such line", () => {
		// With no subtitle named, the line under a name is the row's other groups: the time at the
		// row's end was among them, so the row said it twice, once in full on a line of its own.
		const { container } = render(tile("d2"));
		const under = container.querySelector(".dd-lines")?.textContent;
		// Only the row a week old writes its time as it is, and once.
		expect(under).not.toContain("Nov 20, 2026");
		expect(under?.split("Nov 3, 2026")).toHaveLength(2);
	});

	it("draws no line under a name where there is nothing to write on it", () => {
		// The time is the row's end and the name its title: an empty line was drawn all the same,
		// a box for a host that styles the line with padding or a border.
		const { container } = render(tile("d2"));
		expect(container.querySelectorAll(".dd-lines-title")).toHaveLength(2);
		expect(container.querySelectorAll(".dd-lines-sub")).toHaveLength(0);
	});

	it("writes under the name every other group but those the row already shows, whichever group is the name", () => {
		// The second group named as the title: the line under it was that same group again.
		const { container } = render(
			<ListTile
				messages={ENGLISH}
				locale="en-US"
				timeZone="UTC"
				widget={{ kind: "list", title: "By plan", queries: {}, display: { title: "d2" } }}
				answer={
					{
						columns: [
							{ id: "d1", role: "dimension", label: "Who", type: "string" },
							{ id: "d2", role: "dimension", label: "Plan", type: "string" },
							{ id: "m1", role: "measure", label: "Sessions", type: "int" },
						],
						rows: [["ada@example.com", "Pro", 3]],
					} as never
				}
			/>,
		);
		expect(container.querySelector(".dd-lines-title")?.textContent).toBe("Pro");
		expect(container.querySelector(".dd-lines-sub")?.textContent).toBe("ada@example.com");
	});

	it("keeps up with the clock while it is shown", () => {
		const { container } = render(tile("d2"));
		act(() => {
			vi.advanceTimersByTime(2 * MINUTE);
		});
		expect(metas(container)[0]?.text).toBe("Saved at 43 min. ago");
	});

	it("is the time as it is where no clock is read: on a server, and so in the browser's first draw", () => {
		const html = renderToString(tile("d2"));
		expect(html).toContain("Nov 20, 2026, 9:02 PM");
		expect(html).not.toContain("ago");
	});

	it("leaves a number at the end of a row as it is, and brief", () => {
		const { container } = render(tile("m1"));
		expect(metas(container)).toEqual([
			{ text: "Sessions 3", title: null, brief: "true" },
			{ text: "Sessions 1", title: null, brief: "true" },
		]);
	});

	it("keeps a brief end on its row in a narrow list, where a long one goes under", () => {
		expect(NARROW).toContain('.dd-lines-meta:not([data-brief="true"]) {');
		expect(NARROW).not.toMatch(/\.dd-lines-meta \{/u);
	});
});
