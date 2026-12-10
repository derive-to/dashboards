import type {
	DateRange,
	MetaMember,
	MetaResponse,
	StoredQuery,
	Widget,
} from "@derive-to/dashboards-core";

import { type LibraryWidgetKind, TITLE_MOST } from "@derive-to/dashboards-core";
import { asksNothing, eligibleField } from "./builder/options";

type Source = MetaResponse["sources"][number];
type Start = { source: Source; measure: MetaMember };
type Tile = { widget: Widget; at: { x: number; y: number; w: number; h: number } };

/** Use the viewer's own metadata. A parameterized measure needs the full builder or host. */
export const starterMeasures = (meta: MetaResponse) =>
	meta.sources.flatMap((source) =>
		source.measures.filter(asksNothing).map((measure) => ({ source, measure })),
	);

/** Prefer the model's date; infer a date only when it is unambiguous. */
function singleDate(source: Source) {
	const times = source.dimensions.filter((d) => eligibleField(d, "time"));
	return times.length === 1 ? times[0] : times.find((d) => d.id === source.defaultTime);
}

/** Explicit, small enumerations and booleans make useful breakdowns without guessing at IDs. */
function category(source: Source) {
	return source.dimensions.find(
		(d) =>
			eligibleField(d, "group") &&
			(d.type === "boolean" ||
				(Array.isArray(d.values) && d.values.length >= 2 && d.values.length <= 12)),
	);
}

export function starterLayout(
	start: Start,
	range: DateRange,
	renderers: { line: boolean; bar: boolean },
): Tile[] {
	const { source, measure } = start;
	const date = singleDate(source);
	const time = date === undefined ? {} : { time: { dimension: date.id, range } };
	const main: StoredQuery = {
		kind: "aggregate",
		source: source.name,
		measures: [{ id: "value", measure: measure.id }],
		...time,
	};
	const tile = (kind: LibraryWidgetKind, title: string, query: StoredQuery): Widget => ({
		kind,
		title: title.slice(0, TITLE_MOST),
		queries: { main: query },
	});
	const tiles: Tile[] = [
		{ widget: tile("number", measure.label, main), at: { x: 0, y: 0, w: 4, h: 2 } },
	];
	if (date !== undefined) {
		tiles.push({
			widget: tile(renderers.line ? "line" : "table", measure.label + " · " + date.label, {
				...main,
				time: { dimension: date.id, range, grain: "day" },
			}),
			at: { x: 4, y: 0, w: 8, h: 4 },
		});
	}
	const by = category(source);
	if (by !== undefined)
		tiles.push({
			widget: tile(renderers.bar ? "bar" : "table", measure.label + " · " + by.label, {
				...main,
				dimensions: [{ id: "group", member: by.id }],
			}),
			at: main.time === undefined ? { x: 4, y: 0, w: 8, h: 4 } : { x: 0, y: 4, w: 12, h: 4 },
		});
	return tiles;
}
