import type { ResultCell, TileAnswer } from "@derive-to/dashboards-core";
import { useMemo } from "react";
import { groupName } from "../bucket-name";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { MarkAbove, MarksAbove as Marks } from "./marks-above";
import { sizesOf } from "./marks-above";
import { isLine, type OpenedMark } from "./props";
import { Columns } from "./Trend";

type Format = ReturnType<typeof useDashboards>;

/** A group's value that reads as nothing alone: a number or a yes or no, which says its field ("Pause months: 1"). */
const isFigure = (cell: ResultCell) => typeof cell === "number" || typeof cell === "boolean";

/**
 * A mark's name: its row's groups, as its tile names them ("Week of Sep 28", "Pause · No
 * coupon"), a bare figure with its field before it, as the drill's own heading writes one.
 */
function nameOf(
	answer: Pick<TileAnswer, "time">,
	at: { columns: Marks["columns"]; one: MarkAbove },
	format: Format,
) {
	const { one } = at;
	return at.columns
		.flatMap((column, i) => {
			if (isLine(column)) return [];
			const cell = one.row[i] ?? null;
			const text = groupName(answer, { cell, column }, format);
			return [isFigure(cell) ? `${column.label}: ${text}` : text];
		})
		.join(" · ");
}

/**
 * The tile's marks as a row of columns over a drill's details (`marks-above.ts`): the one the
 * drill is of at full strength among the others, named with its value until another is pointed
 * at, and each a button that moves the drill to it.
 */
export function MarksAbove(props: {
	answer: Pick<TileAnswer, "time">;
	above: Marks;
	/** Moves the drill to a mark. */
	onGo: (mark: OpenedMark) => void;
}) {
	const format = useDashboards();
	const { answer, above, onGo } = props;
	const bars = useMemo(() => {
		const sizes = sizesOf(above.marks);
		return above.marks.map((one, i) => ({
			bar: {
				name: nameOf(answer, { columns: above.columns, one }, format),
				text: formatCell(one.cell, above.line, format),
				width: sizes[i] ?? 0,
				negative: (one.value ?? 0) < 0,
			},
			selection: String(i),
		}));
	}, [answer, above, format]);
	return (
		<div className="dd-drill-marks">
			<Columns
				bars={bars}
				held={above.held}
				details={format.messages.drillHint}
				onOpen={(place) => {
					const to = above.marks[Number(place)];
					if (to !== undefined) onGo(to.mark);
				}}
			/>
		</div>
	);
}
