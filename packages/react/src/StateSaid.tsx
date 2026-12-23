import { useDashboards } from "./context";

// What a tile says in place of what it draws, each state in one way for every tile.

/**
 * Loading: the theme draws the shapes of what is coming in the place it will take, and the
 * word is said to a screen reader. With no theme the word is there to see.
 */
export function Loading({ busy = true }: { busy?: boolean }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-tile-state" aria-busy={busy} data-waiting="">
			{busy ? <span className="dd-sr">{messages.loading}</span> : null}
		</div>
	);
}

/** A refusal in the server's own words. */
export const Refused = ({ message }: { message: string }) => (
	<div className="dd-tile-state dd-tile-error" role="alert">
		{message}
	</div>
);

/** What was not read, said quietly, with Try again where there is a way to. */
export function NotRead({ said, again }: { said: string; again: (() => void) | undefined }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-tile-state dd-tile-error">
			<span>{said}</span>
			{again === undefined ? null : (
				<button type="button" className="dd-button" onClick={again}>
					{messages.drillRetry}
				</button>
			)}
		</div>
	);
}
