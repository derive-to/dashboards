import {
	type ColumnSettings,
	displayOf,
	type Widget,
	widgetEdits,
} from "@derive-to/dashboards-core";
import { type ReactNode, useContext, useState } from "react";
import { emptyBuilder, widgetOf } from "../builder/base";
import { rowOrderOf } from "../builder/entries";
import { fieldOptions, measureOptions } from "../builder/options";
import { Picker, unhinted } from "../builder/Picker";
import { type Builder, useBuilder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { type EditingHere, TileEditingContext } from "../kinds/context";
import type { SortBy, TileColumn, Update } from "../kinds/types";
import { MadeDocContext, TileStepsContext } from "../steps-context";
import { ColumnMenu, MenuStep } from "./ColumnMenu";
import { columnEdit } from "./edit";

// A heading of the library's own table while it is edited: the menu any table has, and under it
// what its query can add or lose. The builder's own changes make each, so a measure added here
// is the measure the builder would add.

/** The widget's query as the builder changes it, each change sent as one step. */
function useQuery(widget: Widget, widgetId: string): Builder {
	const steps = useContext(TileStepsContext);
	return useBuilder(undefined, {
		state: emptyBuilder(widget),
		onChange: (next) => {
			const after = widgetOf(next);
			if (after !== undefined) steps?.take(() => widgetEdits(widgetId, widget, after));
		},
		unasked: true,
	});
}

/** Adding a measure or a group, removing this one, and the builder for the rest. */
function QuerySteps(props: { b: Builder; id: string; widgetId: string; close: () => void }) {
	const { messages } = useDashboards();
	const steps = useContext(TileStepsContext);
	const { b, id, close } = props;
	const [adding, setAdding] = useState<"measure" | "group">();
	const { query } = b.state;
	if (query === undefined || steps === undefined) return null;
	const stop = () => {
		setAdding(undefined);
	};
	if (adding !== undefined) {
		const measures = adding === "measure";
		return (
			<Picker
				options={
					measures
						? measureOptions(b.meta, query.source).filter((o) =>
								o.id.startsWith(`${query.source}.`),
							)
						: unhinted(fieldOptions(b.meta, query.source, "group"))
				}
				placeholder={measures ? messages.searchFields : messages.searchOnlyFields}
				autoFocus
				onPick={(member) => {
					close();
					if (measures) b.addMeasure(member);
					else b.addGroup(member);
				}}
				onClose={stop}
			/>
		);
	}
	const isMeasure = query.measures.some((m) => m.id === id);
	const isGroup = (query.dimensions ?? []).some((d) => d.id === id);
	const removed = (run: (entry: string) => void) => () => {
		close();
		run(id);
	};
	return (
		<>
			<MenuStep
				label={messages.addMeasureColumn}
				onPick={() => {
					setAdding("measure");
				}}
			/>
			<MenuStep
				label={messages.addGroupColumn}
				onPick={() => {
					setAdding("group");
				}}
			/>
			{isMeasure ? (
				<MenuStep
					label={messages.removeColumn}
					// A table asks for one measure at least.
					off={query.measures.length < 2}
					onPick={removed(b.removeMeasure)}
				/>
			) : null}
			{isGroup ? <MenuStep label={messages.removeColumn} onPick={removed(b.removeGroup)} /> : null}
			<MenuStep
				label={messages.editData}
				onPick={() => {
					close();
					steps.edit(props.widgetId);
				}}
			/>
		</>
	);
}

/** The order of every row, kept with the widget: the server orders them, not the page. */
function sortingOf(b: Builder): {
	sorted: SortBy | undefined;
	sort: (by?: SortBy) => void;
} {
	const order = rowOrderOf(b.state.query);
	return {
		sorted:
			order === undefined
				? undefined
				: { id: order.by, way: order.dir === "desc" ? "descending" : "ascending" },
		sort: (by) => {
			b.setOrder(
				by === undefined ? undefined : { by: by.id, dir: by.way === "descending" ? "desc" : "asc" },
			);
		},
	};
}

export type QueryColumnProps = {
	/** The column by the name the widget's query gives it, named as it is set. */
	column: TileColumn;
	/** Every column as the answer has it. */
	columns: readonly TileColumn[];
	widget: Widget;
};

function Heading({
	column,
	columns,
	editing,
	...props
}: QueryColumnProps & { editing: EditingHere }): ReactNode {
	// The next edit is of the widget as the last one made it, saved yet or not.
	const widget = useContext(MadeDocContext)?.widgets[editing.widgetId] ?? props.widget;
	const b = useQuery(widget, editing.widgetId);
	const { columnSettings: set, columnOrder } = displayOf("table", widget.display);
	const settings: ColumnSettings = {
		...(set === undefined ? {} : { columnSettings: set }),
		...(columnOrder === undefined ? {} : { columnOrder }),
	};
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a tile's own update takes any option by name; these are two of a table's
	const update = editing.update as Update<ColumnSettings>;
	return (
		<ColumnMenu
			column={column}
			edit={columnEdit({ columns, settings, update })}
			sorting={sortingOf(b)}
		>
			{(close) => <QuerySteps b={b} id={column.id} widgetId={editing.widgetId} close={close} />}
		</ColumnMenu>
	);
}

/**
 * `ColumnMenu` for a table drawn from a query: under what any column has, adding a measure or a
 * group and removing this one, and an order the server keeps. Its name alone where the table is
 * only read.
 */
export function QueryColumn(props: QueryColumnProps) {
	const editing = useContext(TileEditingContext);
	return editing === undefined ? props.column.label : <Heading {...props} editing={editing} />;
}
