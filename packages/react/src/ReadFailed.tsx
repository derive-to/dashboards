import { useDashboards } from "./context";

/** A list that could not be read (the history, a page of it): said, with a way to try again. */
export function ReadFailed({ error, retry }: { error: unknown; retry: () => void }) {
	const { messages } = useDashboards();
	if (error === undefined) return null;
	return (
		<p className="dd-tile-error" role="alert">
			{messages.readFailed}{" "}
			<button type="button" className="dd-button dd-quiet" onClick={retry}>
				{messages.drillRetry}
			</button>
		</p>
	);
}
