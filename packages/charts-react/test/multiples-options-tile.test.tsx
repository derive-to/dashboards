import { multiplesChart } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planOf, tileEnv, tileProps } from "./answer-parts";
import { tasksAndHoursByStatus, weeklyByStatus } from "./answers";

// The multiples tile's columns: each small chart drawn as columns standing on zero. One case for
// the option reaching the chart, one for the tile without it, and one by category, where the
// tile draws bars and the option has nothing to change.

vi.mock("@derive-to/dashboards-charts", async (importOriginal) => {
	const charts = await importOriginal<typeof import("@derive-to/dashboards-charts")>();
	return { ...charts, multiplesChart: vi.fn<typeof charts.multiplesChart>(charts.multiplesChart) };
});

beforeEach(() => {
	vi.mocked(multiplesChart).mockClear();
});

const ENV = tileEnv({ width: 480, height: 280 });

/** The options a multiples tile's chart is asked for, with the widget's display options. */
function askedOf(of: TileAnswer, display: Record<string, unknown>) {
	const props = tileProps(of, "multiples");
	const plan = planOf(
		{ ...props, widget: { kind: "multiples", title: "Tasks", queries: {}, display } },
		"multiples",
	);
	plan?.draw(ENV);
	return { plan, options: vi.mocked(multiplesChart).mock.lastCall?.[1] };
}

describe("a multiples tile drawn as columns", () => {
	it("asks its chart for columns in each panel", () => {
		expect(askedOf(weeklyByStatus, { columns: true }).options).toEqual({
			shared: true,
			shape: "columns",
		});
	});

	it("asks for each panel's own scale and columns together", () => {
		expect(askedOf(weeklyByStatus, { columns: true, ownScales: true }).options).toEqual({
			shared: false,
			shape: "columns",
		});
	});

	it("draws lines without it, as it always has", () => {
		expect(askedOf(weeklyByStatus, {}).options).toEqual({ shared: true });
	});

	it("draws bars by category, where there are no panels to draw as columns", () => {
		const { plan, options } = askedOf(tasksAndHoursByStatus, { columns: true });
		expect(plan?.drew).toBe("bar");
		expect(options).toBeUndefined();
	});
});
