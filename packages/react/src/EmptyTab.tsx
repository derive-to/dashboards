import type { DateRange, MetaResponse } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "./context";
import { useRangeText } from "./filters/context";
import { starterLayout, starterMeasures } from "./starter-layout";
import type { Board } from "./useBoard";

function StarterPreview({ tiles }: { tiles: ReturnType<typeof starterLayout> }) {
	const { messages } = useDashboards();
	const rangeText = useRangeText();
	const range = tiles[0]?.widget.queries["main"]?.time?.range;
	return (
		<>
			<ul className="dd-start-preview" aria-label={messages.starterPreview}>
				{tiles.map(({ widget, at }) => (
					<li key={at.x + ":" + at.y}>{widget.title}</li>
				))}
			</ul>
			{range !== undefined && <p className="dd-start-range">{rangeText(range)}</p>}
		</>
	);
}

/** Suggest a layout without asking for data or changing the draft until the author accepts. */
export function EmptyTab({
	board,
	enabled,
	onCreated,
	tab,
	range,
	onAdd,
}: {
	board: Board;
	enabled: boolean;
	onCreated: (id: string) => void;
	tab: string;
	range: DateRange;
	onAdd: () => void;
}) {
	const { client, contextKey, renderers, messages } = useDashboards();

	const { data, error, isLoading } = useSWR<MetaResponse, Error>(
		enabled ? metaKey(contextKey) : null,
		() => client.meta(),
	);
	const [selected, setSelected] = useState("");
	const choices = data === undefined ? [] : starterMeasures(data);
	const start = choices.find(({ measure }) => measure.id === selected) ?? choices[0];
	const tiles =
		start === undefined
			? []
			: starterLayout(start, range, {
					line: Object.hasOwn(renderers, "line"),
					bar: Object.hasOwn(renderers, "bar"),
				});
	const apply = async () => {
		const prefix = crypto.randomUUID();
		const added = await board.edit.apply(
			tiles.map(({ widget, at }, i) => ({
				type: "widget.add",
				id: prefix + "-" + i,
				tab,
				widget,
				at,
			})),
		);
		if (added) onCreated(prefix + "-0");
	};
	return (
		<div className="dd-empty">
			{start === undefined ? (
				<p role="status">
					{error === undefined
						? isLoading
							? messages.loading
							: messages.emptyTab
						: messages.readFailed}
				</p>
			) : (
				<>
					<label className="dd-start-field">
						{messages.measure}
						<select
							value={start.measure.id}
							onChange={(e) => {
								setSelected(e.target.value);
							}}
						>
							{choices.map(({ source, measure }) => (
								<option key={measure.id} value={measure.id}>
									{source.label} · {measure.label}
								</option>
							))}
						</select>
					</label>
					<StarterPreview tiles={tiles} />
					<button
						type="button"
						className="dd-button dd-primary"
						disabled={board.edit.busy || board.edit.retrying}
						onClick={() => {
							void apply();
						}}
					>
						{messages.addStarterLayout}
					</button>
				</>
			)}
			<button type="button" className="dd-button" onClick={onAdd}>
				{messages.addWidget}
			</button>
		</div>
	);
}
