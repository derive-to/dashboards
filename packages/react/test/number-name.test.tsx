import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { describedBy, tileDrill } from "../src/drill/props";
import { ENGLISH, NumberTile } from "../src/index";

// What a number tile's headline is called and says. A screen reader hears the measure with the
// number ("Revenue $1,487,340"), not the number alone, and the value in full is in the page, not
// only in a `title` that touch and keyboard never reach: read as the headline's description,
// and shown under it while it has focus.

afterEach(cleanup);

/** A value that is there, or the test stops. */
function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("expected a value");
	return value;
}

const answer = {
	columns: [{ id: "m1", role: "measure", label: "Revenue", type: "decimal", unit: "USD" }],
	rows: [[{ t: "decimal", v: "1487340.03" }]],
	compare: { rows: [[{ t: "decimal", v: "1487000.00" }]] },
	status: "complete",
	receipt: {},
	drill: { execution: "exec", answer: "now", previous: { answer: "then" } },
} as unknown as TileAnswer;

/** The tile, its marks read with the element `note` names when one is given (a tile not updated). */
function tile(note?: string) {
	const own = tileDrill({
		answer,
		format: { messages: ENGLISH, locale: "en-US" },
		origin: { kind: "dashboard", dashboardId: "work", widgetId: "revenue", picks: {} },
		onDrill: () => {},
	});
	const drill = own === undefined || note === undefined ? own : describedBy(own, note);
	render(
		<NumberTile
			answer={answer}
			widget={{ kind: "number", title: "Revenue", queries: {} }}
			locale="en-US"
			messages={ENGLISH}
			{...(drill === undefined ? {} : { drill })}
		/>,
	);
}

describe("a number tile's headline", () => {
	it("is named by its measure and the number as seen", () => {
		tile();
		expect(
			screen.getByRole("button", { name: "Revenue $1,487,340. Open what is behind it." }),
		).toBeTruthy();
	});

	it("names its period before by the measure too", () => {
		tile();
		expect(
			screen.getByRole("button", {
				name: "Revenue up 0.023% (+$340.03) from $1,487,000. Open what is behind it.",
			}),
		).toBeTruthy();
	});

	it("names a period before that did not move as a sentence, the measure set off from it", () => {
		cleanup();
		const same = {
			...answer,
			compare: { rows: [[{ t: "decimal", v: "1487340.03" }]] },
		} as unknown as TileAnswer;
		render(
			<NumberTile
				answer={same}
				widget={{ kind: "number", title: "Revenue", queries: {} }}
				locale="en-US"
				messages={ENGLISH}
				drill={must(
					tileDrill({
						answer: same,
						format: { messages: ENGLISH, locale: "en-US" },
						origin: { kind: "dashboard", dashboardId: "work", widgetId: "revenue", picks: {} },
						onDrill: () => {},
					}),
				)}
			/>,
		);
		// "Revenue No change from …" ran the measure into a sentence that starts with a capital.
		expect(
			screen.getByRole("button", {
				name: "Revenue: No change from $1,487,340. Open what is behind it.",
			}),
		).toBeTruthy();
	});

	it("is described by its value in full, which is in the page and not only a title", () => {
		tile();
		const headline = screen.getByRole("button", { name: /^Revenue \$1,487,340\./u });
		const by = String(headline.getAttribute("aria-describedby"));
		expect(document.querySelector(`[id="${by}"]`)?.textContent).toBe("$1,487,340.03");
		fireEvent.focus(headline);
		expect(screen.getByText("$1,487,340.03")).toBeTruthy();
	});

	it("is read with its tile's note as well as its value in full, when its tile is not updated", () => {
		tile("stale-note");
		const headline = screen.getByRole("button", { name: /^Revenue \$1,487,340\./u });
		const [full, note, ...more] = String(headline.getAttribute("aria-describedby")).split(" ");
		expect(document.querySelector(`[id="${String(full)}"]`)?.textContent).toBe("$1,487,340.03");
		expect([note, more]).toEqual(["stale-note", []]);
	});

	it("adds no description when the number is written in full already", () => {
		cleanup();
		const small = {
			...answer,
			rows: [[{ t: "decimal", v: "205.35" }]],
			compare: undefined,
		} as unknown as TileAnswer;
		render(
			<NumberTile
				answer={small}
				widget={{ kind: "number", title: "Revenue", queries: {} }}
				locale="en-US"
				messages={ENGLISH}
			/>,
		);
		expect(document.querySelector("[aria-describedby]")).toBeNull();
	});
});
