import { PLACES_MOST } from "../format/number";
import type { DurationUnit, WrittenAs } from "../query/types";

/**
 * How a table's columns are shown, over what its rows say of them: by column, its name, width,
 * how its numbers are written and whether it is out of sight, and the order they stand in. Two
 * options side by side (`columnSettings`, `columnOrder`), so two people who each change a column keep
 * both changes. A table of any kind keeps them this way: the library's names a column by its
 * query's entry, a host's by its own rows' columns. None of it asks for data.
 */

/** What is set for one column; what is not set is as the rows say. */
export type ColumnSetting = WrittenAs & {
	label?: string;
	/** In pixels, `COLUMN_LEAST` to `COLUMN_MOST`. */
	width?: number;
	/** Out of sight, with the rest of its setting kept for when it is back. */
	hidden?: boolean;
};

export type ColumnSettings = {
	columnSettings?: Readonly<Record<string, ColumnSetting>>;
	/** The columns in the order shown. One not named comes after those that are. */
	columnOrder?: readonly string[];
};

export const COLUMN_LEAST = 40;
export const COLUMN_MOST = 1200;

const UNITS: readonly DurationUnit[] = ["day", "hour", "minute", "second"];

const whole = (value: unknown, least: number, most: number) =>
	Number.isInteger(value) && Number(value) >= least && Number(value) <= most;

const FITS: Readonly<Record<keyof ColumnSetting, (value: unknown) => boolean>> = {
	label: (value) => typeof value === "string",
	width: (value) => whole(value, COLUMN_LEAST, COLUMN_MOST),
	hidden: (value) => typeof value === "boolean",
	places: (value) => whole(value, 0, PLACES_MOST),
	durationUnit: (value) => UNITS.some((unit) => unit === value),
};

/** Whether a value is a column's setting: each part it has is one of these, and of its type. */
export function isColumnSetting(value: unknown): value is ColumnSetting {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	return Object.entries(value).every(
		([part, held]) =>
			Object.hasOwn(FITS, part) &&
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- hasOwn has just shown part is a key
			FITS[part as keyof ColumnSetting](held),
	);
}

/** A column of rows, as far as its place goes: groups stand before the measures of them, and the rest as they come. */
export type Placeable = { id: string; part?: "group" | "measure" };

/** A column in its place, with what is set for it. */
export type PlacedColumn<C> = { column: C; setting: ColumnSetting };

const NOTHING: ColumnSetting = {};

/**
 * The columns of a table's rows in the order set, those out of sight among them, each with its
 * setting. Groups stay before measures whatever the order says, so a row reads from what it is
 * to what it comes to, and a total's name spans the groups it adds up. A name the rows do not
 * have is passed over, and a column with no place set keeps its own after those that have one.
 */
export function placedColumns<C extends Placeable>(
	columns: readonly C[],
	{ columnSettings: set = {}, columnOrder = [] }: ColumnSettings,
): PlacedColumn<C>[] {
	const place = new Map(columnOrder.map((id, at) => [id, at]));
	const rank = (column: C) => place.get(column.id) ?? columnOrder.length;
	const part = (column: C) => (column.part === "group" ? 0 : 1);
	return columns
		.toSorted((a, b) => part(a) - part(b) || rank(a) - rank(b))
		.map((column) => ({
			column,
			setting: Object.hasOwn(set, column.id) ? (set[column.id] ?? NOTHING) : NOTHING,
		}));
}

/**
 * The order after a column is put where another stands, those out of sight keeping their places
 * among the rest; undefined where it cannot go there, among columns of the other part, or is
 * there already.
 */
export function columnMovedTo(
	columns: readonly Placeable[],
	settings: ColumnSettings,
	move: { id: string; to: string },
): string[] | undefined {
	const order = placedColumns(columns, settings).map(({ column }) => column);
	const from = order.findIndex((column) => column.id === move.id);
	const to = order.findIndex((column) => column.id === move.to);
	const moved = order[from];
	if (moved === undefined || from === to || order[to]?.part !== moved.part) return undefined;
	return order
		.toSpliced(from, 1)
		.toSpliced(to, 0, moved)
		.map((column) => column.id);
}

/** The column in sight a column would change places with, one step left or right; none at an end. */
export function columnBeside(
	columns: readonly Placeable[],
	settings: ColumnSettings,
	step: { id: string; by: -1 | 1 },
): string | undefined {
	const shown = placedColumns(columns, settings).filter(({ setting }) => setting.hidden !== true);
	const at = shown.findIndex(({ column }) => column.id === step.id);
	const beside = at === -1 ? undefined : shown[at + step.by]?.column;
	return beside?.part === shown[at]?.column.part ? beside?.id : undefined;
}

/** The settings after one column's parts are changed: a part set to undefined goes, and a column with none left. */
export function columnSet(
	{ columnSettings = {} }: ColumnSettings,
	id: string,
	change: { readonly [Part in keyof ColumnSetting]?: ColumnSetting[Part] | undefined },
): Readonly<Record<string, ColumnSetting>> {
	const { [id]: was, ...others } = columnSettings;
	const next = Object.fromEntries(
		Object.entries({ ...was, ...change }).filter(([, value]) => value !== undefined),
	);
	return Object.keys(next).length === 0 ? others : { ...others, [id]: next };
}
