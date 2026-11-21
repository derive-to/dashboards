import { MINUS, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { formatCell, plotValue } from "./format";
import type { CellFormat, Messages } from "./messages";

// How a change is written, by what it is a change of: under a headline number and in a drill's
// Breakdown of the change alike. A rate's change is in points, since the difference of two
// percents is no percent of anything and no fraction either. Any other change is written as
// the value itself is, with its sign.

type Format = CellFormat & { messages: Messages };

/**
 * The size of a rate's change in points ("4.1 pts"), to a tenth. `size` is as the rate's
 * column holds its values: a fraction of one, or points.
 */
export function pointsText(
	size: number,
	column: Pick<ResultColumn, "fraction">,
	format: Format,
): string {
	const points = Math.abs(size) * (column.fraction === true ? 100 : 1);
	const written = formatCell(Math.round(points * 10) / 10, { type: "float" }, format);
	return format.messages.changePoints(written);
}

/**
 * A change with its sign, written as the line it is a change of: "−4.1 pts" of a rate,
 * "+$121.50" of an amount, "+6" of a count. A rate's change under a twentieth of a point is
 * written as none, which has no sign.
 */
export function signedChange(
	change: ResultCell,
	line: ResultColumn | undefined,
	format: Format,
): string {
	const size = plotValue(change) ?? undefined;
	if (line?.format !== "percent" || size === undefined)
		return formatCell(change, { ...line, signed: true }, format);
	const text = pointsText(size, line, format);
	if (text === pointsText(0, line, format)) return text;
	return `${size > 0 ? "+" : MINUS}${text}`;
}
