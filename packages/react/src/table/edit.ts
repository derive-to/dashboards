import {
	type ColumnSetting,
	type ColumnSettings,
	columnBeside,
	columnMovedTo,
	columnSet,
	placedColumns,
} from "@derive-to/dashboards-core";
import type { DragEvent } from "react";
import type { TileColumn, Update } from "../kinds/types";

/** The parts of a column a person changes; one set to undefined goes back to what the rows say. */
export type ColumnChange = {
	readonly [Part in keyof ColumnSetting]?: ColumnSetting[Part] | undefined;
};

/** What a heading spreads to be dragged to another's place, and to be dropped on. */
export type ColumnDrag = {
	draggable: true;
	onDragStart: (event: DragEvent) => void;
	onDragOver: (event: DragEvent) => void;
	onDrop: (event: DragEvent) => void;
};

/** Writes a table's columns. What it is given is the caller's to keep, so an option of any array fits. */
export type ColumnsUpdate = Update<{
	columnSettings?: Record<string, ColumnSetting>;
	columnOrder?: string[];
}>;

/** Changing a table's columns: the same steps for the library's table and a host's own. */
export type ColumnEdit = {
	/** Every column in its place, those out of sight among them. */
	all: readonly { column: TileColumn; setting: ColumnSetting }[];
	/** Changes one column. Typing is one step to undo: give the part being typed as `typing`. */
	set: (id: string, change: ColumnChange, typing?: keyof ColumnSetting) => void;
	/** Puts a column where another stands. */
	moveTo: (id: string, to: string) => void;
	/** The column one step to a side that it would change places with; none at an end. */
	beside: (id: string, by: -1 | 1) => string | undefined;
	drag: (id: string) => ColumnDrag;
};

/** The column being dragged. One pointer drags one thing, whichever table it is in. */
let dragged: { id: string; of: readonly TileColumn[] } | undefined;

/** The steps that change a table's columns, each written with `update`. */
export function columnEdit(a: {
	columns: readonly TileColumn[];
	settings: ColumnSettings;
	update: ColumnsUpdate;
}): ColumnEdit {
	const { columns, settings, update } = a;
	const moveTo = (id: string, to: string) => {
		const columnOrder = columnMovedTo(columns, settings, { id, to });
		if (columnOrder !== undefined) update({ columnOrder });
	};
	return {
		all: placedColumns(columns, settings),
		set: (id, change, typing) => {
			update(
				{ columnSettings: columnSet(settings, id, change) },
				typing === undefined ? {} : { step: `column:${id}:${typing}` },
			);
		},
		moveTo,
		beside: (id, by) => columnBeside(columns, settings, { id, by }),
		drag: (id) => ({
			draggable: true,
			onDragStart: () => {
				dragged = { id, of: columns };
			},
			onDragOver: (event) => {
				if (dragged?.of === columns) event.preventDefault();
			},
			onDrop: (event) => {
				if (dragged?.of !== columns) return;
				event.preventDefault();
				moveTo(dragged.id, id);
				dragged = undefined;
			},
		}),
	};
}
