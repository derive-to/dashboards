import { pathDigest } from "./drill-identity";
import type { Opened } from "./drill-open";
import { drawnOf, sealAnswer } from "./drill-seal";
import type { Answered } from "./execute";

/** An answer of a view sealed once, under this drill's execution and path. */
export async function sealedView(
	o: Opened,
	answer: Answered,
	extra: { limited?: boolean; search?: { member: string; text: string } },
) {
	const parent = await pathDigest(o.drill.steps);
	const range = answer.receipt.range;
	return sealAnswer(o.scope, drawnOf(answer, answer.rows, range, extra), {
		exec: o.pinned.id,
		parent,
	});
}
