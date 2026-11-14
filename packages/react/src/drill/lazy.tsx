import { lazy, Suspense } from "react";
import type { DrillPanelProps } from "./DrillPanel";

/** The panel's code, loaded the first time a drill opens: a page that never drills never loads it. */
const Loaded = lazy(async () => ({ default: (await import("./DrillPanel")).DrillPanel }));

/**
 * The drill panel (`DrillPanel` in `./DrillPanel`), loaded on first use: every export of the
 * React entry reaches the panel through here, so no bundler pulls it in with the dashboard.
 */
export function DrillPanel(props: DrillPanelProps) {
	// Nothing to draw until there is a drill: its own state, or the state of the host's controller.
	if ((props.controller?.state ?? props.state) === undefined) return null;
	return (
		<Suspense fallback={null}>
			<Loaded {...props} />
		</Suspense>
	);
}
