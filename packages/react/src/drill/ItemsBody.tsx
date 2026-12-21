import type { DrillItemsView } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import { OnlyToggle } from "./Controls";
import type { PanelOptions } from "./DrillPanel";
import { Items } from "./Items";
import { RecordCount } from "./ItemsFoot";
import { itemFields, showsFields } from "./state";
import type { DrillController } from "./useDrill";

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
	const { items: read, hasMore, loadingMore, moreError } = d.items;
	const records = { ...view, items: read };
	const draw = (shown: DrillItemsView, changed: boolean) => (
		<Items
			count={(range) =>
				changed ? (
					<p className="dd-records-count" aria-live="polite">
						{format.messages.drillShowing(shown.items.length, String(read.length))}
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
			{Tools === undefined || read.length === 0 ? (
				draw(records, false)
			) : (
				<Tools
					view={records}
					complete={!hasMore && !loadingMore && !moreError && view.truncated !== true}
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
