import type { DrillItemsView, DrillView } from "@derive-to/dashboards-core";
import { type RecordFind, useDashboards } from "../context";
import { formatCell } from "../format";
import { OnlyToggle } from "./Controls";
import type { PanelOptions } from "./DrillPanel";
import { Items } from "./Items";
import { RecordCount } from "./ItemsFoot";
import { itemFields, showsFields } from "./state";
import type { DrillController } from "./useDrill";

type ItemsAsk = Extract<DrillView, { by: "items" }>;

/** The search and order asked of the whole list, and how to ask for others. */
function findOf(d: DrillController): RecordFind {
	const { search, order, ...view }: ItemsAsk = d.view?.by === "items" ? d.view : { by: "items" };
	return {
		...(search === undefined ? {} : { search }),
		...(order === undefined ? {} : { order }),
		updating: d.updating,
		set: (next) => {
			const text = next.search?.trim() ?? "";
			d.setView({
				...view,
				...(text === "" ? {} : { search: text }),
				...(next.order === undefined ? {} : { order: next.order }),
			});
		},
	};
}

/**
 * What a host's tools are given of the records read so far: the view that holds them, whether
 * they are the whole list, and the search and order asked of it.
 */
function toolsOf(d: DrillController, view: DrillItemsView) {
	const { items, hasMore, loadingMore, moreError, truncated, readAll } = d.items;
	const find = findOf(d);
	const whole = !hasMore && !loadingMore && moreError === undefined && !truncated;
	return {
		view: { ...view, items, ...(truncated ? { truncated: true as const } : {}) },
		complete: whole && !d.updating,
		find,
		readAll,
		// A search that found nothing keeps its box, or it could not be cleared.
		offered: items.length > 0 || find.search !== undefined || find.order !== undefined,
	};
}

/** Items: the Only filter, a percentile's marker row, then the rows. */
export function ItemsBody(a: { d: DrillController; view: DrillItemsView; props: PanelOptions }) {
	const format = useDashboards();
	const { d, view, props } = a;
	const p = view.percentile;
	const Tools = format.components.RecordTools;
	const fields = showsFields(d.state);
	const setFields = (wide: boolean) => {
		if (d.state) d.setView(itemFields(d.state, wide).view, "push");
	};
	const { offered, ...tools } = toolsOf(d, view);
	const draw = (shown: DrillItemsView, changed: boolean) => (
		<Items
			count={(range) =>
				changed ? (
					<p className="dd-records-count" aria-live="polite">
						{format.messages.drillShowing(shown.items.length, String(tools.view.items.length))}
					</p>
				) : (
					<RecordCount d={d} range={range} />
				)
			}
			fields={fields}
			switchMode={() => {
				setFields(!fields);
			}}
			view={shown}
			items={shown.items}
			options={props}
			noun={d.summary?.noun?.one}
			timeZone={d.summary?.receipt.calendar.timezone}
			Empty={props.components?.Empty}
		/>
	);
	return (
		<>
			<OnlyToggle d={d} />
			{p === undefined || d.summary === undefined ? null : (
				<p className="dd-drill-marker">
					{format.messages.drillPercentile(
						p,
						formatCell(d.summary.value, d.summary.column, format),
					)}
				</p>
			)}
			{Tools === undefined || !offered ? (
				draw(tools.view, false)
			) : (
				<Tools
					{...tools}
					fields={fields}
					showFields={() => {
						setFields(true);
					}}
				>
					{draw}
				</Tools>
			)}
		</>
	);
}
