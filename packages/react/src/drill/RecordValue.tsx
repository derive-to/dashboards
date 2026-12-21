import type { DrillItem, ItemColumn } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { CellFormat } from "../messages";
import { ValueIcon } from "../value-icon";
import { columnShape } from "./item-parts";

/**
 * One field of a record, as the kit writes it after the host's icon for the value; or as the
 * host draws it (`components.RecordValue`), handed those words.
 */
export function RecordValue(props: { item: DrillItem; column: ItemColumn; format: CellFormat }) {
	const Own = useDashboards().components.RecordValue;
	const { column } = props;
	const value = props.item.values[column.member] ?? null;
	const text = formatCell(value, columnShape(column), props.format);
	if (Own !== undefined) return <Own member={column.member} value={value} text={text} />;
	return (
		<>
			{typeof value === "string" && column.type === "string" ? (
				<ValueIcon dimension={column.member} value={value} />
			) : null}
			{text}
		</>
	);
}
