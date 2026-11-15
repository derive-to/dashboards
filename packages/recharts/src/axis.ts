import { formatTick } from "@derive-to/dashboards-react";
import type { Series } from "./series";

/**
 * A percent axis's ticks: from 0 up past the data in a step a person reads (5%, 10%, 25%...),
 * so it reads 0, 10, 20, 30% and never 6.5%. All zero reaches 100%, not 400% of nothing.
 */
export function percentTicks(max: number, full: number): number[] {
	const top = max > 0 ? max : full;
	const step =
		[0.05, 0.1, 0.2, 0.25, 0.5, 1].map((s) => s * full).find((s) => top / s <= 5) ?? full;
	const count = Math.ceil(top / step - 1e-9);
	return Array.from({ length: count + 1 }, (_v, i) => Number((i * step).toFixed(6)));
}

type Point = Readonly<Record<string, unknown>>;

/** Counts tick in whole numbers (no 2.5 tasks); percents tick on round steps. */
export function yAxis(series: readonly Series[], points: readonly Point[], locale?: string) {
	const column = series[0]?.column;
	const whole = column?.type === "int";
	const full = column?.fraction === true ? 1 : 100;
	const values = points.flatMap((p) =>
		series.map((s) => p[s.key]).filter((v): v is number => typeof v === "number"),
	);
	const ticks =
		column?.format === "percent" ? percentTicks(Math.max(0, ...values), full) : undefined;
	return {
		allowDecimals: !whole,
		tickFormatter: axisFormat(series, locale),
		...(ticks === undefined ? {} : { ticks, domain: [0, ticks.at(-1) ?? full] as const }),
	};
}

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
}
