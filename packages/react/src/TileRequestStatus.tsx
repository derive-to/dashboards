import { useDashboards } from "./context";
import type { Stale } from "./tile-store";

/** Keep one live region mounted. A visible notice sits below the tiles without moving them. */
export function TileRequestStatus(props: {
	stale: ReadonlyMap<string, Stale>;
	updating: boolean;
	unreachable: boolean;
	signedOut: boolean;
}) {
	const { messages } = useDashboards();
	const trying = [...props.stale.values()].filter((why) => why === "failed").length;
	const visible = props.signedOut
		? messages.dashboardSignedOutShown
		: props.unreachable
			? messages.dashboardUnreachable
			: props.updating && !trying
				? messages.updatingTiles
				: undefined;
	return (
		<p
			className={visible === undefined ? "dd-sr-only" : "dd-tile-note dd-unreachable"}
			role="status"
		>
			{visible ?? (trying ? messages.tilesNotUpdatedYet(trying) : "")}
		</p>
	);
}
