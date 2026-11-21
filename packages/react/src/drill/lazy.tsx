import { lazyPart } from "../lazy";
import type { DrillPanelProps } from "./DrillPanel";

const OpenPanel = lazyPart(async () => (await import("./DrillPanel")).DrillPanel);

/** An unopened dashboard leaves the drill chunk unloaded, including during server rendering. */
export function DrillPanel(props: DrillPanelProps) {
	if ((props.controller?.state ?? props.state) === undefined) return null;
	return <OpenPanel {...props} />;
}
