import type { DateRange } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RangeEditor } from "../src/builder/RangeEditor";
import { grainKept, grainsOf } from "../src/builder/ranges";
import { createDashboardsClient, DashboardsProvider } from "../src/index";

// Fixed days set from outside the editor (the dashboard's range, an undo) show as themselves.

afterEach(() => {
	cleanup();
});

const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
const ui = (range: { from: string; to: string }) => (
	<DashboardsProvider client={client}>
		<RangeEditor range={range} onChange={() => {}} />
	</DashboardsProvider>
);

const shown = (container: HTMLElement) =>
	[...container.querySelectorAll<HTMLInputElement>("input[type=date]")].map((i) => i.value);

describe("a range's days", () => {
	it("show the range given, and the new one when it changes", () => {
		const { container, rerender } = render(ui({ from: "2026-11-28", to: "2026-12-05" }));
		expect(shown(container)).toEqual(["2026-11-28", "2026-12-04"]);
		rerender(ui({ from: "2026-11-01", to: "2026-11-08" }));
		expect(shown(container)).toEqual(["2026-11-01", "2026-11-07"]);
	});
});

describe("a rolling range's count", () => {
	const editor = (range: DateRange) => {
		const changes: DateRange[] = [];
		render(
			<DashboardsProvider client={client}>
				<RangeEditor
					range={range}
					onChange={(r) => {
						changes.push(r);
					}}
				/>
			</DashboardsProvider>,
		);
		return changes;
	};

	it("goes up to a day of minutes, and stops there", () => {
		const changes = editor({ last: 60, unit: "minute", includeCurrent: true });
		const count = screen.getByRole("spinbutton");
		fireEvent.change(count, { target: { value: "1440" } });
		fireEvent.change(count, { target: { value: "5000" } });
		const most = { last: 1440, unit: "minute", includeCurrent: true };
		expect(changes).toEqual([most, most]);
	});

	it("says a range counted back from now ends with today", () => {
		editor({ last: 2, unit: "month", includeCurrent: true, rolling: true });
		expect(screen.getByLabelText("Including today")).toBeTruthy();
	});
});

describe("the grains a range may be drawn by", () => {
	const day = { from: "2026-11-01", to: "2026-11-02" };
	const month = { last: 1, unit: "month", includeCurrent: true } as const;

	it("leave out minutes past a day, but never the one drawn now", () => {
		expect(grainsOf(day, "hour")[0]).toBe("minute");
		expect(grainsOf(month, "day")[0]).toBe("hour");
		expect(grainsOf(month, "minute")[0]).toBe("minute");
	});

	it("change when a new range is too long for the one it had", () => {
		expect(grainKept(day, "minute")).toBe("minute");
		expect(grainKept(month, "minute")).toBe("day");
	});
});
