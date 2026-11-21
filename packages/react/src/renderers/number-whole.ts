import { type TileAnswer, wholeAnswer } from "@derive-to/dashboards-core";

/**
 * The answer a number tile reads its figures from. An answer with a whole (`time.whole`) is
 * read as its whole: the whole's columns and rows, and the comparison's whole as the
 * comparison's rows, so the headline, its second figure, its change and the line under it
 * are the whole range's and never a bucket's. A comparison with no whole has no rows to read,
 * so the line under the number is left out. The rows are the answer's own, so a drill finds
 * them where the answer holds them. An answer with no whole is read as it is.
 */
export function figuresAnswer(answer: TileAnswer): TileAnswer {
	const whole = wholeAnswer(answer);
	if (whole === undefined) return answer;
	const { time: _time, whole: _whole, compare, ...rest } = answer;
	if (compare === undefined) return { ...rest, ...whole };
	const { time: _before, whole: before, ...kept } = compare;
	return { ...rest, ...whole, compare: { ...kept, rows: before?.rows ?? [] } };
}
