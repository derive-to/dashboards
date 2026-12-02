import type { DrillCrumb } from "@derive-to/dashboards-core";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardsProvider } from "../src/context";
import { countText } from "../src/drill/counts";
import { crumbText, useStepName } from "../src/drill/Header";
import { ENGLISH } from "../src/messages";
import { fakeClient } from "./fake";

const format = { locale: "en-US", messages: ENGLISH } as Parameters<typeof crumbText>[1];

describe("a breadcrumb step for the whole of a tile", () => {
	it("reads as the total, or as the period before, never as an empty value", () => {
		expect(crumbText({ label: "", value: null, kind: "total" }, format, "UTC")).toBe("Total");
		expect(
			crumbText({ label: "", value: null, kind: "total", previous: true }, format, "UTC"),
		).toBe("The period before");
		expect(crumbText({ label: "Assignee", value: null, kind: "group" }, format, "UTC")).toBe(
			"No assignee",
		);
	});
});

describe("a breadcrumb step over several fields", () => {
	const part = (label: string, value: string | number | null) =>
		({ label, value, kind: "group" }) as const;

	it("names each field's value as that field reads, an empty one by its field and never as null", () => {
		expect(
			crumbText(
				{
					label: "Offer type · Coupon · Pause months",
					value: null,
					kind: "group",
					parts: [
						part("Offer type", "Discount"),
						part("Coupon", "HALF_OFF_1M"),
						part("Pause months", null),
					],
				},
				format,
				"UTC",
			),
		).toBe("Discount · HALF_OFF_1M · No pause months");
	});

	it("says the field of a part that is a number, which reads as nothing alone", () => {
		const crumb = {
			label: "Offer type · Pause months",
			value: null,
			kind: "group" as const,
			parts: [part("Offer type", "Pause"), part("Pause months", 1)],
		};
		expect(crumbText(crumb, format, "UTC")).toBe("Pause · Pause months: 1");
	});

	it("says the field of a number however it was sent: as text by a driver, or as an exact amount", () => {
		const of = (value: DrillCrumb["value"]) =>
			crumbText(
				{
					label: "Offer type · Pause months",
					value: null,
					kind: "group",
					parts: [part("Offer type", "Pause"), { label: "Pause months", value, kind: "group" }],
				},
				format,
				"UTC",
			);
		expect(of("1")).toBe("Pause · Pause months: 1");
		expect(of({ t: "int", v: "3" })).toBe("Pause · Pause months: 3");
		// A text that is not a number names itself.
		expect(of("3 months")).toBe("Pause · 3 months");
	});

	it("names a time by its field until the zone its days are cut in is known, never in the reader's own", () => {
		const day = {
			label: "Created",
			value: "2026-11-09T05:00:00Z",
			kind: "time",
			grain: "day",
		} as const;
		expect(crumbText(day, format, "America/New_York")).toBe("Nov 9");
		// The answer has not come: its zone is not known yet.
		const answer: { timeZone?: string } = {};
		expect(crumbText(day, format, answer.timeZone)).toBe("Created");
	});

	// A row of a list holds when it was opened: a moment, sent as the text of an instant.
	it("writes a moment as a date and time in the dashboard's zone, never as the text it was sent in", () => {
		const opened = { label: "Opened", value: "2026-11-28T21:08:26.000Z", instant: true } as const;
		const row = {
			label: "Subject · Opened",
			value: null,
			kind: "group" as const,
			parts: [part("Subject", "Cannot reset my password"), { ...opened, kind: "group" as const }],
		};
		expect(crumbText(row, format, "America/New_York")).toBe(
			"Cannot reset my password · Nov 28, 2026, 4:08 PM",
		);
		expect(crumbText({ ...opened, kind: "group" }, format, "UTC")).toBe("Nov 28, 2026, 9:08 PM");
		// As Postgres writes one, in its session's zone.
		expect(
			crumbText({ ...opened, value: "2026-11-28 16:08:26-05", kind: "group" }, format, "UTC"),
		).toBe("Nov 28, 2026, 9:08 PM");
		// The answer has not come: its zone is not known yet.
		const answer: { timeZone?: string } = {};
		expect(crumbText({ ...opened, kind: "group" }, format, answer.timeZone)).toBe("Opened");
	});

	it("names an empty text by its field too, as the row it was opened from does", () => {
		const coupon = { label: "Offer type · Coupon", value: null, kind: "group" as const };
		expect(
			crumbText(
				{ ...coupon, parts: [part("Offer type", "Discount"), part("Coupon", "")] },
				format,
				"UTC",
			),
		).toBe("Discount · No coupon");
		expect(crumbText(part("Coupon", ""), format, "UTC")).toBe("No coupon");
	});
});

describe("a breadcrumb step for a week", () => {
	const week = {
		label: "Week",
		value: "2026-11-09T00:00:00Z",
		kind: "time",
		grain: "week",
	} as const;
	const bucket = { from: "2026-11-09T00:00:00Z", to: "2026-11-16T00:00:00Z" };
	it("includes the week’s year in the drill heading when the original range crosses New Year", () => {
		const from = "2026-12-28T00:00:00Z";
		const { result, unmount } = renderHook(
			() =>
				useStepName({
					crumb: { ...week, value: from },
					timeZone: "UTC",
					title: "Tasks",
					waiting: false,
					siblings: undefined,
					range: { from, to: "2027-01-11T00:00:00Z" },
				}),
			{
				wrapper: ({ children }) => (
					<DashboardsProvider client={fakeClient([])} locale="en-US">
						{children}
					</DashboardsProvider>
				),
			},
		);
		expect(result.current.name).toBe("Week of Dec 28, 2026");
		unmount();
	});
	it("says so far while it is still running, as the chart names it", () => {
		expect(crumbText({ ...week, bucket }, format, "UTC")).toBe("Week of Nov 9");
		expect(
			crumbText(
				{ ...week, bucket: { ...bucket, to: "2026-11-12T00:00:00Z", partial: "end" } },
				format,
				"UTC",
			),
		).toBe("Week of Nov 9 (so far)");
	});
});

describe("a count, wherever it shows", () => {
	it("preserves the exact count above ten thousand", () => {
		expect(countText({ t: "int", v: "9876" }, format)).toBe("9,876");
		expect(countText({ t: "int", v: "123456" }, format)).toBe("123,456");
	});
});
