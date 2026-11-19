import { useState } from "react";
import type { Bar } from "./Bars";

const periodName = (bar: Bar) => (bar.note === undefined ? bar.name : `${bar.name} · ${bar.note}`);

function Column({
	bar,
	selection,
	onOpen,
}: {
	bar: Bar;
	selection: string | undefined;
	onOpen: (selection: string) => void;
}) {
	const label = `${periodName(bar)}, ${bar.text}`;
	const column = (
		<span
			className="dd-drill-column"
			data-negative={bar.negative}
			style={{ blockSize: `${Math.max(bar.width, 2)}%` }}
		/>
	);
	return selection === undefined ? (
		// biome-ignore lint/a11y/noNoninteractiveTabindex: focusing an undrillable mark shows its value in the caption, just as hovering does.
		<span role="img" aria-label={label} tabIndex={0}>
			{column}
		</span>
	) : (
		<button
			type="button"
			aria-label={label}
			onClick={() => {
				onOpen(selection);
			}}
		>
			{column}
		</button>
	);
}
/** Over time as columns, oldest to newest: each bucket a column to scale, a button when it goes deeper. */
export function Columns(props: {
	bars: { bar: Bar; selection?: string | undefined }[];
	onOpen: (selection: string) => void;
}) {
	const [hover, setHover] = useState<number>();
	const [focus, setFocus] = useState<number>();
	const last = props.bars.length - 1;
	const complete = props.bars.findLastIndex(({ bar }) => bar.note === undefined);
	const at = Math.min(hover ?? focus ?? (complete < 0 ? last : complete), last);
	const active = props.bars[at]?.bar;
	return (
		<figure className="dd-drill-trend">
			<figcaption>
				{active && periodName(active)} <strong>{active?.text}</strong>
			</figcaption>
			<ol className="dd-drill-columns">
				{props.bars.map(({ bar, selection }, i) => {
					return (
						<li
							// biome-ignore lint/suspicious/noArrayIndexKey: buckets are in time order.
							key={i}
							data-active={i === at}
							onPointerEnter={() => {
								setHover(i);
							}}
							onPointerLeave={() => {
								setHover(undefined);
							}}
							onFocus={() => {
								setFocus(i);
							}}
							onBlur={() => {
								setFocus(undefined);
							}}
						>
							<Column bar={bar} selection={selection} onOpen={props.onOpen} />
						</li>
					);
				})}
			</ol>
			<div className="dd-drill-axis" aria-hidden="true">
				<span>{props.bars[0]?.bar.name}</span>
				{props.bars.length > 1 ? <span>{props.bars.at(-1)?.bar.name}</span> : null}
			</div>
		</figure>
	);
}
