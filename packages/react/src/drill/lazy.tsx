import type { DrillState } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { lazyPart } from "../lazy";
import type { DrillPanelProps } from "./DrillPanel";

function LoadingPanel({ title, onClose }: DrillPanelProps) {
	const { messages } = useDashboards();
	if (onClose === undefined) return null;
	return (
		<div className="dd-drill">
			<h2 className="dd-drill-title" tabIndex={-1}>
				{title ?? messages.drillTitle}
			</h2>
			<button
				type="button"
				className="dd-drill-icon dd-drill-close"
				aria-label={messages.close}
				onClick={onClose}
			>
				<span aria-hidden="true">×</span>
			</button>
			<p role="status">{messages.loading}</p>
		</div>
	);
}

const OpenPanel = lazyPart(async () => (await import("./DrillPanel")).DrillPanel, LoadingPanel);

/** An unopened dashboard leaves the drill chunk unloaded, including during server rendering. */
export function DrillPanel(props: DrillPanelProps) {
	if ((props.controller?.state ?? props.state) === undefined) return null;
	return <OpenPanel {...props} />;
}

const LoadingRecords = () => {
	const { messages } = useDashboards();
	return (
		<p className="dd-tile-state" aria-busy="true">
			{messages.loading}
		</p>
	);
};

const OpenRecords = lazyPart(
	async () => (await import("./RecordsInPlace")).RecordsInPlace,
	LoadingRecords,
);

/** A tile's records in place, loaded with the drill's chunk only when a tile lists them. */
export function RecordsInPlace({ state }: { state: DrillState }) {
	return <OpenRecords state={state} />;
}
