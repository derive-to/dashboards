import { useEffect, useRef } from "react";
import { countOf } from "./counts";
import type { DrillController } from "./useDrill";

/** The step a drill is at, without its view: the fields tried are kept for one step. */
const stepOf = (d: DrillController) => JSON.stringify([d.state?.origin, d.state?.path]);

/** Whether the reader picked the field shown: one asked for that this did not move to. */
function pickedByReader(d: DrillController, tried: ReadonlySet<string>) {
	const asked = d.state?.view;
	return asked?.by === "breakdown" && asked.member !== undefined && !tried.has(asked.member);
}

/** A Breakdown shown with no groups, of a step that has rows, and no search narrowing it. */
function emptyBreakdown(d: DrillController) {
	const shown = d.shown;
	if (shown?.by !== "breakdown" || shown.search !== undefined || d.updating) return;
	if (shown.answer.rows.length > 0 || countOf(d.summary?.itemCount) <= 0) return;
	return shown;
}

/** The next field to try: the first offered that is not the one shown and was not tried. */
function nextField(d: DrillController, tried: ReadonlySet<string>): string | undefined {
	const shown = emptyBreakdown(d);
	if (shown === undefined || pickedByReader(d, tried)) return;
	return shown.offered.find((f) => f.id !== shown.member && !tried.has(f.id))?.id;
}

/**
 * A Breakdown the reader did not pick (the one it opens on, or one this moved to) that has no
 * groups while the step has rows (every row unassigned, say) moves on to the next field offered,
 * once each, so a step with rows never opens on "Nothing to show". A field the reader picked
 * stays, empty or not.
 */
export function useFilledField(d: DrillController) {
	const tried = useRef<{ step: string; fields: Set<string> }>({ step: "", fields: new Set() });
	const step = stepOf(d);
	if (tried.current.step !== step) tried.current = { step, fields: new Set() };
	const next = nextField(d, tried.current.fields);
	const member = d.shown?.by === "breakdown" ? d.shown.member : undefined;
	const { setView } = d;
	useEffect(() => {
		const { fields } = tried.current;
		if (next === undefined || fields.has(next)) return;
		if (member !== undefined) fields.add(member);
		fields.add(next);
		setView({ by: "breakdown", member: next }, "replace");
	}, [next, member, setView]);
}
