import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH, NumberTile } from "../src/index";

afterEach(cleanup);

/** A number tile answer with the period before: now and was as exact decimals. */
const answer = (now: string, was: string) =>
	({
		columns: [{ id: "m1", role: "measure", label: "Revenue", type: "decimal" }],
		rows: [[{ t: "decimal", v: now }]],
		compare: { rows: [[{ t: "decimal", v: was }]] },
	}) as unknown as TileAnswer;

const tile = (now: string, was: string) =>
	render(
		<NumberTile
			answer={answer(now, was)}
			widget={{ kind: "number", title: "Revenue", queries: {} }}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);

describe("the change against the period before", () => {
	it("is exact for amounts past what a float holds", () => {
		tile("9007199254740993.00", "9007199254740992.00");
		expect(screen.getByText(/^\+1(\.00)? from/u)).toBeTruthy();
	});

	it("says No change when exact amounts are equal, and a fall with a minus", () => {
		tile("12.50", "12.5");
		expect(screen.getByText(/No change from/u)).toBeTruthy();
		cleanup();
		tile("10.25", "12.5");
		expect(screen.getByText(/^−2\.25 from/u)).toBeTruthy();
	});

	it("writes the change and the period before in the headline's places, so they add up", () => {
		tile("1980.84", "1732.31");
		expect(screen.getByText("1,981")).toBeTruthy();
		expect(screen.getByText("+249 from 1,732")).toBeTruthy();
	});

	it("writes a duration's change in the unit of the value it stands beside", () => {
		const day = 86_400_000_000;
		const durations = {
			columns: [
				{
					id: "m1",
					role: "measure",
					label: "Median",
					type: "float",
					format: "duration",
					unit: "microsecond",
				},
			],
			rows: [[4.8 * day]],
			compare: { rows: [[4 * day]] },
		} as unknown as TileAnswer;
		render(
			<NumberTile
				answer={durations}
				widget={{ kind: "number", title: "Median", queries: {} }}
				locale="en-US"
				messages={ENGLISH}
			/>,
		);
		expect(screen.getByText("4.8 days")).toBeTruthy();
		expect(screen.getByText("+0.8 days from 4 days")).toBeTruthy();
	});
});
