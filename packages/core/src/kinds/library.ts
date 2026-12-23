import type { StandardSchemaV1 } from "../context/types";
import {
	DISPLAY_OPTIONS,
	type DisplayKind,
	type DisplayOf,
	displayIssues,
	displayOf,
	type SharedDisplay,
} from "../document/display";
import { defineKind } from "./define";
import type { KindSize, WidgetKind } from "./types";

/** A library kind's own options: the frame's are every widget's. */
type Own<K extends DisplayKind> = Omit<DisplayOf<K>, keyof SharedDisplay>;

/** The options of a kind the library draws, from its table (`DISPLAY_OPTIONS`), as any schema is. */
function displaySchemaOf<K extends DisplayKind>(kind: K): StandardSchemaV1<Own<K>, Own<K>> {
	return {
		"~standard": {
			version: 1,
			vendor: "derive-dashboards",
			validate: (value) => {
				const issues = displayIssues(kind, value);
				return issues.length > 0 ? { issues } : { value: displayOf(kind, value) };
			},
		},
	};
}

const CHART = { size: { w: 6, h: 4 }, smallest: { w: 4, h: 3 } };

/** A kind the library draws: it reads one query, named "main", built in the builder. */
function kitKind<const K extends DisplayKind>(
	name: K,
	label: string,
	{ size, smallest }: { size: KindSize; smallest: KindSize } = CHART,
): WidgetKind<K, StandardSchemaV1<Own<K>, Own<K>>, { readonly main: "required" }, unknown> {
	return defineKind(name, {
		label,
		options: displaySchemaOf(name),
		queries: { main: "required" },
		add: { opens: "builder" },
		smallest,
		start: () => ({ options: displayOf(name, {}), size }),
	});
}

/** The kinds the library draws, each made as a host's own is (`defineKind`). */
export const kitKinds = {
	number: kitKind("number", "Number", { size: { w: 3, h: 2 }, smallest: { w: 2, h: 2 } }),
	table: kitKind("table", "Table", { ...CHART, smallest: { w: 3, h: 3 } }),
	list: kitKind("list", "List", { ...CHART, smallest: { w: 3, h: 3 } }),
	line: kitKind("line", "Line"),
	bar: kitKind("bar", "Bar"),
	area: kitKind("area", "Area"),
	multiples: kitKind("multiples", "Small multiples"),
	heatmap: kitKind("heatmap", "Heatmap"),
	funnel: kitKind("funnel", "Funnel"),
	// A ring fits a quarter of the board, as a host's donut card does.
	parts: kitKind("parts", "Parts of a whole", { ...CHART, smallest: { w: 3, h: 2 } }),
	density: kitKind("density", "Density"),
	scatter: kitKind("scatter", "Scatter"),
	slope: kitKind("slope", "Slope"),
	interval: kitKind("interval", "Interval"),
	calendar: kitKind("calendar", "Calendar"),
	chord: kitKind("chord", "Chord"),
	loom: kitKind("loom", "Loom"),
} satisfies { [K in DisplayKind]: WidgetKind<K> };

/** Whether the library draws a kind: its table of options is then its own to check. */
export const isKitKind = (name: string): name is DisplayKind =>
	Object.hasOwn(DISPLAY_OPTIONS, name);
