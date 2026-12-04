import type { DrillState } from "@derive-to/dashboards-core";
import { useContext, useState } from "react";
import { useDashboards } from "../context";
import { DrillHostContext } from "./host";
import { ItemsBody } from "./ItemsBody";
import { ItemsFoot } from "./ItemsFoot";
import { Failed } from "./PanelStates";
import { useDrill } from "./useDrill";

/**
 * A tile's records, listed in place as its drill lists them: the same rows and columns, the
 * list or the table, more on request, and each record opening as the host opens it (its own
 * page, beside the dashboard). The tile's records are its whole answer: no step to go back to.
 */
export function RecordsInPlace({ state }: { state: DrillState }) {
	const { messages } = useDashboards();
	const host = useContext(DrillHostContext);
	// The tile's new answer (another context, a refresh) lists its own records from the start;
	// until it comes, the last list waits and is not read again.
	const [held, setHeld] = useState({ from: state, current: state });
	if (held.from !== state) setHeld({ from: state, current: state });
	const current = held.from === state ? held.current : state;
	const setCurrent = (next: DrillState) => {
		setHeld({ from: state, current: next });
	};
	const d = useDrill({
		state: current,
		onStateChange: (next) => {
			if (next !== undefined) setCurrent(next);
		},
	});
	if (d.status === "error")
		return (
			<Failed
				d={d}
				close={() => {
					setCurrent(state);
				}}
			/>
		);
	const shown = d.shown;
	if (d.status === "loading" || shown?.by !== "items")
		return (
			<p className="dd-tile-state" aria-busy="true">
				{messages.loading}
			</p>
		);
	return (
		<div className="dd-records-in-place" aria-busy={d.updating}>
			<ItemsBody d={d} view={shown} props={host?.items ?? {}} />
			<ItemsFoot d={d} />
		</div>
	);
}
