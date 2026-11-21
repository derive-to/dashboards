import type { Doc, DrillGroupedView, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Bars } from "../src/drill/Bars";
import { bucketText, formatBucket, formatCell, formatInstantAt } from "../src/format";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsProvider,
	type TileRendererProps,
} from "../src/index";
import { doc, fakeClient, receipt } from "./fake";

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

	it("is left as sent where there is no zone to read it in, the same on a server and in a browser", () => {
		expect(bucketText(NOON, "hour", { locale: "en-US" })).toBe(NOON);
		expect(formatCell(NOON, { type: "time", grain: "hour" }, { locale: "en-US" })).toBe(NOON);
		// The public namer of a bucket's date has no zone to give: an hour is not a date.
		expect(formatBucket(NOON, "hour", "en-US")).toBe(NOON);
	});

	// On November 1, 2026 New York's clocks go back at 2:00: 1:00 AM comes twice, an hour apart.
	it.each([
		["2026-11-01T04:00:00.000000Z", "Nov 1, 2026, 12:00 AM"],
		["2026-11-01T05:00:00.000000Z", "Nov 1, 2026, 1:00 AM EDT"],
		["2026-11-01T06:00:00.000000Z", "Nov 1, 2026, 1:00 AM EST"],
		["2026-11-01T07:00:00.000000Z", "Nov 1, 2026, 2:00 AM"],
	])("that a clock change repeats says which of the two it is: %s", (instant, written) => {
		const format = { locale: "en-US", timeZone: "America/New_York" };
		expect(spaced(bucketText(instant, "hour", format))).toBe(written);
		expect(spaced(formatCell(instant, { type: "time", grain: "hour" }, format))).toBe(written);
	});

	it("is read as UTC when its label names no zone of its own, never in the zone the code runs in", () => {
		// A host's own rows may carry an hour with no zone ("2026-03-11 12:00:00"): read on the
		// wall of whatever machine draws it, a server and a browser would write different hours.
		const at = (label: string) =>
			spaced(bucketText(label, "hour", { locale: "en-US", timeZone: "America/New_York" }));
		expect(at("2026-03-11 12:00:00")).toBe("Mar 11, 2026, 8:00 AM");
		expect(at("2026-03-11T12:00:00.000000")).toBe("Mar 11, 2026, 8:00 AM");
		expect(at("2026-03-11T12:00:00+02:00")).toBe("Mar 11, 2026, 6:00 AM");
	});

	it("says its zone where a clock set back half an hour repeats it, as on Lord Howe Island", () => {
		// 5 April 2026, 2:00 AM at +11:00 is set back to 1:30 AM at +10:30: 1:30 is read twice.
		const at = (label: string) =>
			spaced(bucketText(label, "hour", { locale: "en-US", timeZone: "Australia/Lord_Howe" }));
		const [first, second] = [at("2026-04-04T14:30:00Z"), at("2026-04-04T15:00:00Z")];
		expect(first).toMatch(/^Apr 5, 2026, 1:30 AM \S+/u);
		expect(second).toMatch(/^Apr 5, 2026, 1:30 AM \S+/u);
		expect(first).not.toBe(second);
		// An hour no clock change touches says its wall time alone.
		expect(at("2026-04-04T12:30:00Z")).toBe("Apr 4, 2026, 11:30 PM");
	});

	it("says its zone where a clock set back two hours repeats it, as at Troll station", () => {
		// 25 October 2026, 3:00 AM at +02:00 is set back to 1:00 AM at +00:00: 1:00 and 2:00
		// are each read twice.
		const at = (label: string) =>
			spaced(bucketText(label, "hour", { locale: "en-US", timeZone: "Antarctica/Troll" }));
		const ones = [at("2026-10-24T23:00:00Z"), at("2026-10-25T01:00:00Z")];
		const twos = [at("2026-10-25T00:00:00Z"), at("2026-10-25T02:00:00Z")];
		for (const one of ones) expect(one).toMatch(/^Oct 25, 2026, 1:00 AM \S+/u);
		for (const two of twos) expect(two).toMatch(/^Oct 25, 2026, 2:00 AM \S+/u);
		expect(new Set([...ones, ...twos]).size).toBe(4);
		expect(at("2026-10-25T03:00:00Z")).toBe("Oct 25, 2026, 3:00 AM");
	});

	it("is left as sent when its label is not a time at all, whatever it holds", () => {
		const at = (label: string) =>
			bucketText(label, "hour", { locale: "en-US", timeZone: "America/New_York" });
		expect(at("not a time")).toBe("not a time");
		expect(at("")).toBe("");
		expect(at("2026-02-30 12:00:00")).toBe("2026-02-30 12:00:00");
	});

	it("is left as sent for a zone that is none, in place of throwing", () => {
		expect(bucketText(NOON, "hour", { locale: "en-US", timeZone: "Not/A_Zone" })).toBe(NOON);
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

describe("the one namer of an instant", () => {
	it("reads a time that names no zone as UTC, as an hour's label is read, whatever zone the code runs in", () => {
		const at = (text: string) => spaced(formatInstantAt(text, "hour", "en-US", "America/New_York"));
		expect(at("2026-03-11 12:00:00")).toBe("Mar 11, 2026, 8:00 AM");
		expect(at("2026-03-11T12:00:00.000000")).toBe("Mar 11, 2026, 8:00 AM");
		expect(formatInstantAt("2026-03-11 12:00:00", "day", "en-US", "America/New_York")).toBe(
			"Mar 11",
		);
	});

	it("gives back a text that is not a time as it is", () => {
		expect(formatInstantAt("not a time", "hour", "en-US", "UTC")).toBe("not a time");
		expect(formatInstantAt("", "day", "en-US", "UTC")).toBe("");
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

describe("a mark that opens an hour's rows", () => {
	const hourly: TileAnswer = {
		widgetId: "open",
		columns: [
			{ id: "d1", role: "dimension", label: "Hour", type: "time", grain: "hour" },
			{ id: "m1", role: "measure", label: "Orders", type: "int" },
		],
		rows: [[NOON, { t: "int", v: "1" }]],
		status: "complete",
		receipt: { ...receipt, calendar: { ...receipt.calendar, timezone: "America/New_York" } },
		drill: { execution: "e", answer: "a" },
	};
	const one: Doc = {
		...doc,
		widgets: { ...doc.widgets, open: { kind: "table", title: "Orders by hour", queries: {} } },
		tabs: [{ id: "main", title: "Overview", layout: (doc.tabs[0]?.layout ?? []).slice(0, 1) }],
	};
	const client: DashboardsClient = {
		...fakeClient([]),
		getDashboard: (id) =>
			Promise.resolve({ id, version: 0, document: one, can: { edit: false, manage: false } }),
		async *tiles() {
			await Promise.resolve();
			yield { i: 0, ok: true, result: hourly };
			yield { done: true };
		},
	};

	it("is named by the hour as its cell reads it, in the answer's zone, not as it was sent", async () => {
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const cell = await screen.findByText((text) => spaced(text) === "Mar 11, 2026, 8:00 AM");
		const marks = [...document.querySelectorAll("[data-drill][aria-label]")];
		expect(cell).toBeTruthy();
		expect(marks.length).toBeGreaterThan(0);
		for (const mark of marks) {
			expect(mark.getAttribute("aria-label")).not.toContain("2026-03-11T12:00");
			expect(spaced(mark.getAttribute("aria-label"))).toContain("Mar 11, 2026, 8:00 AM");
		}
	});
});
