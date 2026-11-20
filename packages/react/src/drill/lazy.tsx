import { useSyncExternalStore } from "react";
import type { DrillPanelProps } from "./DrillPanel";

type PanelModule = typeof import("./DrillPanel");
type Load = PanelModule | { error: unknown };
let loaded: Load | null = null;
let pending: Promise<void> | undefined;
const snapshot = () => loaded;
const serverSnapshot = () => null;

async function load() {
	try {
		loaded = await import("./DrillPanel");
	} catch (error) {
		loaded = { error };
	}
}

/** Start the chunk on first open. Each mounted panel hears when the shared import settles. */
function subscribe(notify: () => void) {
	let listener: (() => void) | undefined = notify;
	pending ??= load();
	void pending.then(() => listener?.());
	return () => {
		listener = undefined;
	};
}

function OpenPanel(props: DrillPanelProps) {
	const module = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
	if (!module) return null;
	if ("error" in module) throw module.error;
	return <module.DrillPanel {...props} />;
}

/** An unopened dashboard leaves the drill chunk unloaded, including during server rendering. */
export function DrillPanel(props: DrillPanelProps) {
	if ((props.controller?.state ?? props.state) === undefined) return null;
	return <OpenPanel {...props} />;
}
