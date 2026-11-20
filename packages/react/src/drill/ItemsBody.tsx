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
			<Items
				count={(range) => <RecordCount d={d} range={range} />}
				fields={showsFields(d.state)}
				switchMode={() => {
					if (d.state) d.setView(itemFields(d.state, !showsFields(d.state)).view, "push");
				}}
				view={view}
				items={d.items.items}
				options={props}
				noun={d.summary?.noun?.one}
				timeZone={d.summary?.receipt.calendar.timezone}
				Empty={props.components?.Empty}
			/>
		</>
	);
}
