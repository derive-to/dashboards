import type { TileResult, Widget } from "@derive-dashboards/core";
import { useDashboards } from "./context";

type Props = {
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	/** Control labels by id, to say which filters do not apply to this tile. */
	controlLabels?: ReadonlyMap<string, string>;
};

function Body({ widget, result, loading }: Props) {
	const { renderers, locale } = useDashboards();
	if (result === undefined)
		return (
			<div className="dd-tile-state" aria-busy={loading}>
				{loading ? "Loading" : ""}
			</div>
		);
	if ("error" in result) {
		return (
			<div className="dd-tile-state dd-tile-error" role="alert">
				{result.error.message}
			</div>
		);
	}
	if (result.unreadable === true)
		return <div className="dd-tile-state">You don't have access to this data</div>;
	if (result.rows.length === 0) return <div className="dd-tile-state">No data for this range</div>;
	const Renderer = renderers[widget.kind] ?? renderers["table"];
	return Renderer === undefined ? null : (
		<Renderer answer={result} widget={widget} {...(locale === undefined ? {} : { locale })} />
	);
}

/** Notes under a tile: a viewer's filter that could not apply, or an answer cut at the row cap. */
function Notes({ result, controlLabels }: Props) {
	if (result === undefined || "error" in result) return null;
	const dropped = result.receipt.coverage.dropped.map((id) => controlLabels?.get(id) ?? id);
	return (
		<>
			{dropped.length === 0 ? null : (
				<p className="dd-tile-note">Not filtered by {dropped.join(", ")}</p>
			)}
			{result.status === "truncated" ? (
				<p className="dd-tile-note">Showing the first {result.rows.length} rows</p>
			) : null}
		</>
	);
}

/** One widget: its title, then its answer, a refusal, or an empty state. */
export function Tile(props: Props) {
	return (
		<section className="dd-tile" aria-busy={props.loading} data-kind={props.widget.kind}>
			<h3 className="dd-tile-title">{props.widget.title}</h3>
			<div className="dd-tile-body">
				<Body {...props} />
			</div>
			<Notes {...props} />
		</section>
	);
}
