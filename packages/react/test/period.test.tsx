import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardsProvider } from "../src/index";
import { Span } from "../src/Tile";
import { fakeClient, receipt } from "./fake";

const march = "2026-03-01T00:00:00-05:00";
it.each([
	["2025-06-01T04:00:00Z", "2026-11-20T05:00:00Z", "Jun 1, 2025 to Nov 19, 2026"],
	["2025-12-31T23:50:00-05:00", "2026-01-01T05:00:00Z", "Dec 31 to Dec 31"],
	[march, "2026-03-09T00:00:00-04:00", "Mar 1 to Mar 8"],
	[march, "2026-03-09T00:00:00.000001-04:00", "Mar 1 to Mar 9"],
	[march, march, "No data for this range"],
	["1969-12-29T05:00:00Z", "1969-12-30T05:00:00Z", "Dec 29 to Dec 29"],
	["2400-02-29T05:00:00Z", "2400-03-01T05:00:00.000001Z", "Feb 29 to Mar 1"],
])("labels the included dates in a half-open range %s to %s", (from, to, expected) => {
	const result = {
		widgetId: "w",
		columns: [],
		rows: [],
		status: "complete" as const,
		receipt: {
			...receipt,
			range: { from, to },
			calendar: { ...receipt.calendar, timezone: "America/New_York" },
		},
	};
	expect(
		renderToStaticMarkup(
			<DashboardsProvider locale="en-US" client={fakeClient([])}>
				<Span result={result} />
			</DashboardsProvider>,
		),
	).toContain(expected);
});
