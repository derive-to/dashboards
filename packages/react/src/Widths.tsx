import { GRID_COLUMNS } from "@derive-to/dashboards-core";
import { useDashboards } from "./context";
import { WIDTHS } from "./tile-steps";

/** The share of a row a width is, where there is no pointer to rest on it: 1/4, and 1 for all of it. */
const shareOf = (w: number) =>
	w === GRID_COLUMNS ? "1" : `${String(w / shared(w))}/${String(GRID_COLUMNS / shared(w))}`;
const shared = (w: number, rest = GRID_COLUMNS % w): number =>
	rest === 0 ? w : shared(rest, w % rest);

/** The widths a tile can take by name, on one line, each drawn as the share of the row it is. */
export function Widths(props: {
	/** In a menu its arrow keys reach them; on a panel Tab does. */
	role: "menuitemradio" | "radio";
	now: number | undefined;
	pick: (w: number) => void;
}) {
	const { messages } = useDashboards();
	const { role, now, pick } = props;
	const inMenu = role === "menuitemradio";
	return (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: a group and a radio group are both named.
		<div className="dd-widths" role={inMenu ? "group" : "radiogroup"} aria-label={messages.width}>
			{WIDTHS.map((w) => (
				// biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles it is given take aria-checked.
				<button
					key={w}
					type="button"
					role={role}
					{...(inMenu ? { tabIndex: -1 } : {})}
					aria-checked={now === w}
					aria-label={messages.widthOf(w)}
					title={messages.widthOf(w)}
					data-share={shareOf(w)}
					onClick={() => {
						pick(w);
					}}
				>
					<span style={{ inlineSize: `${String((w / GRID_COLUMNS) * 100)}%` }} />
				</button>
			))}
		</div>
	);
}
