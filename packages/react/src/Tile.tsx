import type { TileResult, Widget } from "@derive-dashboards/core";
import { type ReactNode, useState } from "react";
import { useDashboards } from "./context";
import { RecordsPanel } from "./Records";

type Props = {
	widgetId: string;
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	/** Control labels by id, to say which filters do not apply to this tile. */
	controlLabels?: ReadonlyMap<string, string>;
	/** Buttons beside the title, such as Edit and Remove while the dashboard is a draft. */
	actions?: ReactNode;
	/** What changed about it, beside its title: New, Edited, Moved, or a preview's mark. */
	badge?: ReactNode;
};

function Body({ widget, result, loading }: Props) {
	const { renderers, locale, messages } = useDashboards();
	if (result === undefined)
		return (
			<div className="dd-tile-state" aria-busy={loading}>
				{loading ? messages.loading : ""}
			</div>
		);
	if ("error" in result) {
		return (
			<div className="dd-tile-state dd-tile-error" role="alert">
				{result.error.message}
			</div>
		);
	}
	if (result.unreadable === true) return <div className="dd-tile-state">{messages.noAccess}</div>;
	if (result.rows.length === 0) return <div className="dd-tile-state">{messages.noData}</div>;
	const Renderer = renderers[widget.kind] ?? renderers["table"];
	return Renderer === undefined ? null : (
		<Renderer
			answer={result}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
		/>
	);
}

/** Notes under a tile: a viewer's filter that could not apply, or an answer cut at the row cap. */
function Notes({ result, controlLabels }: Props) {
	const { messages } = useDashboards();
	if (result === undefined || "error" in result) return null;
	const dropped = result.receipt.coverage.dropped.map((id) => controlLabels?.get(id) ?? id);
	return (
		<>
			{dropped.length === 0 ? null : (
				<p className="dd-tile-note">{messages.notFilteredBy(dropped)}</p>
			)}
			{result.status === "truncated" ? (
				<p className="dd-tile-note">{messages.firstRows(result.rows.length)}</p>
			) : null}
		</>
	);
}

/** Whether a tile has rows behind it to show: an answer the viewer can read. */
const hasRows = (result: TileResult | undefined) =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/** One widget: its title, then its answer, a refusal, or an empty state; and the rows behind it on request. */
export function Tile(props: Props) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	return (
		<section className="dd-tile" aria-busy={props.loading} data-kind={props.widget.kind}>
			<header className="dd-tile-header">
				<h3 className="dd-tile-title" title={props.widget.title}>
					{props.widget.title}
				</h3>
				{props.badge}
				<span className="dd-tile-actions">
					{hasRows(props.result) ? (
						<button
							type="button"
							className="dd-tile-rows"
							onClick={() => {
								setOpen(true);
							}}
						>
							{messages.rows}
						</button>
					) : null}
					{props.actions}
				</span>
			</header>
			{open ? (
				<RecordsPanel
					widgetId={props.widgetId}
					widget={props.widget}
					onClose={() => {
						setOpen(false);
					}}
				/>
			) : null}
			<div className="dd-tile-body">
				<Body {...props} />
			</div>
			<Notes {...props} />
		</section>
	);
}
