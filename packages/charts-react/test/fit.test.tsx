import type { Env } from "@derive-to/dashboards-charts";
import { barChart, lineChart, measure, timeBuckets } from "@derive-to/dashboards-charts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Chart } from "../src/index";

afterEach(cleanup);

// A chart told to fit is as tall as its picture asks: a chart of rows says a height of its own
// (`Scene.natural`), and its stage is that tall up to the most a tile grows. One that fills any
// height asks for none and fills its box as before.

const revenue = measure("Revenue", { currency: "USD" });
const bars = (env: Env) =>
	barChart(
		[
			{ label: "Pro", value: 30 },
			{ label: "Team", value: 12 },
			{ label: "Starter", value: 5 },
		],
		{ measure: revenue },
		env,
	);
const line = (env: Env) =>
	lineChart(
		{
			x: timeBuckets("2026-01-01", { grain: "month", count: 3 }),
			series: [{ key: "a", label: "A", slot: 0, values: [1, 2, 3], measure: revenue }],
		},
		{},
		env,
	);

const stage = (container: HTMLElement) => container.querySelector<HTMLElement>(".dd-c-stage");

describe("a chart told to fit", () => {
	it("is as tall as its rows ask, up to the most a tile grows, and says it sizes itself", () => {
		// Three rows of a bar's fullest height (34), under no header: 102.
		const { container } = render(<Chart draw={bars} fit />);
		expect(stage(container)?.style.height).toBe("102px");
		expect(stage(container)?.style.maxHeight).toBe("var(--dd-fit-most, 560px)");
		// `flex: none`: the stage keeps its own height, whatever room its box has.
		expect(stage(container)?.style.flex).toBe("0 0 auto");
		expect(screen.getByRole("group").dataset["fit"]).toBe("content");
		expect(screen.getByRole("group").style.height).toBe("auto");
	});

	it("asks for the same height once its width is known", () => {
		const { container } = render(<Chart draw={bars} width={480} fit />);
		expect(stage(container)?.style.height).toBe("102px");
	});

	it("fills its box when its kind has no height of its own", () => {
		const { container } = render(<Chart draw={line} fit />);
		expect(stage(container)?.style.height).toBe("");
		expect(screen.getByRole("group").dataset["fit"]).toBeUndefined();
		expect(screen.getByRole("group").style.height).toBe("100%");
	});

	it("keeps a height it is given", () => {
		const { container } = render(<Chart draw={bars} width={480} height={200} fit />);
		expect(stage(container)?.style.height).toBe("200px");
		expect(screen.getByRole("group").dataset["fit"]).toBeUndefined();
	});
});

describe("a chart not told to fit", () => {
	it("fills its box, whatever its kind", () => {
		const { container } = render(<Chart draw={bars} />);
		expect(stage(container)?.style.height).toBe("");
		expect(screen.getByRole("group").dataset["fit"]).toBeUndefined();
	});
});
