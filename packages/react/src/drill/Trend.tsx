import { useState } from "react";
import type { Bar } from "./Bars";

function Column({
	bar,
	selection,
	onOpen,
}: {
	bar: Bar;
	selection: string | undefined;
	onOpen: (selection: string) => void;
}) {
	const label = `${bar.name}, ${bar.text}`;
	const column = (
		<span
			className="dd-drill-column"
			data-negative={bar.negative}
			style={{ blockSize: `${Math.max(bar.width, 2)}%` }}
		/>
	);
	return selection === undefined ? (
		<span role="img" aria-label={label}>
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
	const at = Math.min(hover ?? focus ?? last, last);
	const active = props.bars[at]?.bar;
	return (
		<figure className="dd-drill-trend">
			<figcaption>
				{active?.name} <strong>{active?.text}</strong>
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
