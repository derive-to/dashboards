import { useDashboards } from "./context";
import { RETRY, type Stale } from "./tile-store";

/**
 * How the dashboard's requests stand, said once for all its tiles, below them and held at the
 * foot of the view, so its coming moves none. One live region stays mounted for it. Where tiles
 * wait for a request that failed, it offers to ask now.
 */
export function TileRequestStatus(props: {
	stale: ReadonlyMap<string, Stale>;
	updating: boolean;
	unreachable: boolean;
	signedOut: boolean;
}) {
	const { messages } = useDashboards();
	const trying = [...props.stale.values()].filter((why) => why === "failed").length;
	const said = props.signedOut
		? messages.dashboardSignedOutShown
		: props.unreachable
			? messages.dashboardUnreachable
			: trying > 0
				? messages.tilesNotUpdatedYet(trying)
				: props.updating
					? messages.updatingTiles
					: undefined;
	return (
		<div className={said === undefined ? "dd-sr-only" : "dd-tile-note dd-unreachable"}>
			<span role="status">{said ?? ""}</span>
			{trying > 0 && !props.signedOut ? (
				<button
					type="button"
					className="dd-button"
					onClick={() => {
						globalThis.dispatchEvent(new Event(RETRY));
					}}
				>
					{messages.drillRetry}
				</button>
			) : null}
		</div>
	);
}
