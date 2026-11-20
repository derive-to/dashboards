import type { DrillGroupedView } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Bars } from "../src/drill/Bars";
import { bucketText, formatBucket, formatCell } from "../src/format";
import { Dashboard, DashboardsProvider, type TileRendererProps } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

// An hour's bucket is labelled by the instant it starts ("2026-03-11T12:00:00.000000Z"). A
// reader is shown its date and clock time, in the zone the answer's days are cut in, wherever
// it is written: a table's cell, a list, a drill's trend. It was written as sent.

const NOON = "2026-03-11T12:00:00.000000Z";
const spaced = (text: string | null | undefined) => (text ?? "").replaceAll(" ", " ");

describe("an hour's bucket", () => {
	it("is named by its date and clock time in the zone its format carries", () => {
		const at = (timeZone: string) => bucketText(NOON, "hour", { locale: "en-US", timeZone });
		expect(spaced(at("America/New_York"))).toBe("Mar 11, 2026, 8:00 AM");
		expect(spaced(at("UTC"))).toBe("Mar 11, 2026, 12:00 PM");
	});

	it("is never written as sent, whatever zone the reader is in", () => {
		expect(formatBucket(NOON, "hour", "en-US")).not.toContain("T12:00");
	});

	it("reads so in a cell, in the zone its format carries", () => {
		const column = { type: "time", grain: "hour" } as const;
		const format = { locale: "en-US", timeZone: "America/New_York" };
		expect(spaced(formatCell(NOON, column, format))).toBe("Mar 11, 2026, 8:00 AM");
	});

	it("keeps a day's label a date, whatever the zone", () => {
		const format = { locale: "en-US", timeZone: "America/Los_Angeles" };
		expect(bucketText("2026-03-11", "day", format)).toBe("Mar 11");
	});
});

describe("a drill's trend by hour", () => {
	it("names each hour in the answer's own zone", () => {
		const view: DrillGroupedView = {
			by: "trend",
			grain: "hour",
			offered: [],
			drill: { answer: "sealed" },
			answer: {
				columns: [
					{ id: "t", type: "time", role: "time", grain: "hour", label: "Hour" },
					{ id: "m1", role: "measure", type: "int", label: "Orders" },
				],
				rows: [
					[NOON, 4],
					["2026-03-11T13:00:00.000000Z", 9],
				],
				receipt: {
					...receipt,
					calendar: { ...receipt.calendar, timezone: "America/New_York" },
				},
				status: "complete",
			},
		};
		const { container } = render(
			<DashboardsProvider locale="en-US" client={fakeClient([])}>
				<Bars view={view} onOpen={() => {}} />
			</DashboardsProvider>,
		);
		const named = [...container.querySelectorAll("li [aria-label]")].map((mark) =>
			spaced(mark.getAttribute("aria-label")),
		);
		expect(named).toEqual(["Mar 11, 2026, 8:00 AM, 4", "Mar 11, 2026, 9:00 AM, 9"]);
	});
});

describe("a tile's renderer", () => {
	it("is given the zone its answer's days are cut in, to write times in", async () => {
		const seen: (string | undefined)[] = [];
		const Spy = (props: TileRendererProps) => {
			seen.push(props.timeZone);
			return <p>drawn</p>;
		};
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US" renderers={{ table: Spy }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		await screen.findByText("drawn");
		expect(seen.at(-1)).toBe(receipt.calendar.timezone);
	});
});
