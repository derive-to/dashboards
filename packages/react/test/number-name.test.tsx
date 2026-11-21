import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tileDrill } from "../src/drill/props";
import { ENGLISH, NumberTile } from "../src/index";

// What a number tile's headline is called and says. A screen reader hears the measure with the
// number ("Revenue $1,487,340"), not the number alone, and the value in full is in the page, not
// only in a `title` that touch and keyboard never reach: read as the headline's description,
// and shown under it while it has focus.

afterEach(cleanup);

const answer = {
	columns: [{ id: "m1", role: "measure", label: "Revenue", type: "decimal", unit: "USD" }],
	rows: [[{ t: "decimal", v: "1487340.03" }]],
	compare: { rows: [[{ t: "decimal", v: "1487000.00" }]] },
	status: "complete",
	receipt: {},
	drill: { execution: "exec", answer: "now", previous: { answer: "then" } },
} as unknown as TileAnswer;

function tile() {
	const drill = tileDrill({
		answer,
		format: { messages: ENGLISH, locale: "en-US" },
		origin: { kind: "dashboard", dashboardId: "work", widgetId: "revenue", picks: {} },
		onDrill: () => {},
	});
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
				name: "Revenue up $340.03 from $1,487,000. Open what is behind it.",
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
