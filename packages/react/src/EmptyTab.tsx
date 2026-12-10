import type { DateRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "./context";
import { starterLayout, starterMeasures } from "./starter-layout";
import type { Board } from "./useBoard";

/** Suggest a layout without asking for data or changing the draft until the author accepts. */
export function EmptyTab({
	board,
	tab,
	range,
	onAdd,
}: {
	board: Board;
	tab: string;
	range: DateRange;
	onAdd: () => void;
}) {
	const { client, contextKey, renderers, messages } = useDashboards();
	const { data } = useSWR(metaKey(contextKey), () => client.meta());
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
	const apply = () => {
		const prefix = crypto.randomUUID();
		void board.edit.apply(
			tiles.map(({ widget, at }, i) => ({
				type: "widget.add",
				id: prefix + "-" + i,
				tab,
				widget,
				at,
			})),
		);
	};
	return (
		<div className="dd-empty">
			{start === undefined ? (
				<p>{messages.emptyTab}</p>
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
					<ul className="dd-start-preview">
						{tiles.map(({ widget, at }) => (
							<li key={at.x + ":" + at.y}>{widget.title}</li>
						))}
					</ul>
					<button
						type="button"
						className="dd-button dd-primary"
						disabled={board.edit.busy || board.edit.retrying}
						onClick={apply}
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
