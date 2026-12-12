import type { DateRange, MetaResponse } from "@derive-to/dashboards-core";
import { useId, useMemo, useState } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "./context";
import { ChoiceMenu } from "./filters/choice-menu";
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
					<li
						key={at.x + ":" + at.y}
						data-kind={widget.kind}
						style={{ gridColumn: `var(--dd-preview-placement, ${at.x + 1} / span ${at.w})` }}
					>
						<span className="dd-start-symbol" aria-hidden="true" />
						{widget.title}
					</li>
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
	const [selected, setSelected] = useState(() => {
		const last = board.edit.lastStep;
		const first = last?.commands[0];
		if (last?.redone === false && first?.type === "widget.add" && first.tab === tab)
			return first.widget.queries.main?.measures[0]?.measure ?? "";
		return "";
	});
	const fieldId = useId();
	const choices = useMemo(() => (data === undefined ? [] : starterMeasures(data)), [data]);
	const items = useMemo(
		() =>
			choices.map(({ source, measure }) => ({
				id: measure.id,
				label: source.label + " · " + measure.label,
			})),
		[choices],
	);
	const start = choices.find(({ measure }) => measure.id === selected) ?? choices[0];
	const tiles = useMemo(
		() =>
			start === undefined
				? []
				: starterLayout(
						start,
						range,
						{
							line: Object.hasOwn(renderers, "line"),
							bar: Object.hasOwn(renderers, "bar"),
						},
						messages.fittingTitle,
					),
		[start, range, renderers, messages.fittingTitle],
	);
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
		<fieldset
			className="dd-empty"
			aria-label={messages.addWidget}
			disabled={board.edit.busy || board.edit.retrying}
		>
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
					<div className="dd-start-field">
						<label htmlFor={fieldId}>{messages.measure}</label>
						<ChoiceMenu
							id={fieldId}
							label={messages.measure}
							chosen={start.measure.id}
							items={items}
							onPick={setSelected}
							className="dd-control"
						/>
					</div>
					<StarterPreview tiles={tiles} />
					<button
						type="button"
						className="dd-button dd-primary"
						onClick={() => {
							void apply();
						}}
					>
						{messages.addStarterLayout}
					</button>
				</>
			)}
			<button
				type="button"
				className={start === undefined ? "dd-button dd-primary" : "dd-button"}
				onClick={onAdd}
			>
				{messages.addWidget}
			</button>
		</fieldset>
	);
}
