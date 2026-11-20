import { type KeyboardEvent, memo, useCallback, useMemo, useState } from "react";
import type { Bar } from "./Bars";

const periodName = (bar: Bar) => (bar.note === undefined ? bar.name : `${bar.name} · ${bar.note}`);

const Column = memo(function Column({
	bar,
	selection,
	onOpen,
	tabIndex,
}: {
	bar: Bar;
	tabIndex: number;
	selection: string | undefined;
	onOpen: (selection: string) => void;
}) {
	const label = `${periodName(bar)}, ${bar.text}`;
	const column = (
		<span
			className="dd-drill-column"
			data-negative={bar.negative}
			data-partial={bar.note !== undefined || undefined}
			style={{ blockSize: `${Math.max(bar.width, 2)}%` }}
		/>
	);
	return selection === undefined ? (
		// biome-ignore lint/a11y/noNoninteractiveTabindex: focusing an undrillable mark shows its value in the caption, just as hovering does.
		<span role="img" aria-label={label} tabIndex={tabIndex}>
			{column}
		</span>
	) : (
		<button
			tabIndex={tabIndex}
			type="button"
			aria-label={label}
			onClick={() => {
				onOpen(selection);
			}}
		>
			{column}
		</button>
	);
});
function move(event: KeyboardEvent<HTMLOListElement>, tabbable: number, last: number) {
	const backward = getComputedStyle(event.currentTarget).direction === "rtl" ? 1 : -1;
	const destinations: Record<string, number> = {
		ArrowLeft: tabbable + backward,
		ArrowRight: tabbable - backward,
		Home: 0,
		End: last,
	};
	const next = destinations[event.key];
	if (next === undefined) return;
	event.preventDefault();
	const row = event.currentTarget.children[Math.max(0, Math.min(last, next))];
	row?.querySelector<HTMLElement>("[tabindex]")?.focus();
}

function usePeriods(bars: { bar: Bar }[]) {
	const [hover, setHover] = useState<number>();
	const [focus, setFocus] = useState<number>();
	const [entry, setEntry] = useState<number>();
	const last = bars.length - 1;
	const complete = useMemo(() => bars.findLastIndex(({ bar }) => bar.note === undefined), [bars]);
	const at = Math.min(focus ?? (complete < 0 ? last : complete), last);
	const active = bars[Math.min(hover ?? at, last)]?.bar;
	const tabbable = Math.min(entry ?? (complete < 0 ? last : complete), last);
	return {
		active,
		hovering: hover !== undefined,
		at,
		tabbable,
		last,
		setHover,
		focusMark: useCallback((index: number) => {
			setEntry(index);
			setFocus(index);
		}, []),
		clearFocus: useCallback(() => {
			setFocus(undefined);
		}, []),
	};
}

type TrendProps = {
	bars: { bar: Bar; selection?: string | undefined }[];
	onOpen: (selection: string) => void;
};

const Marks = memo(function Marks(
	props: TrendProps &
		Pick<
			ReturnType<typeof usePeriods>,
			"at" | "tabbable" | "setHover" | "focusMark" | "clearFocus"
		>,
) {
	const { at, tabbable, setHover, focusMark, clearFocus } = props;
	return (
		<>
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
							focusMark(i);
						}}
						onBlur={clearFocus}
					>
						<Column
							tabIndex={i === tabbable ? 0 : -1}
							bar={bar}
							selection={selection}
							onOpen={props.onOpen}
						/>
					</li>
				);
			})}
		</>
	);
});

/** Over time as columns, oldest to newest: each bucket a column to scale, a button when it goes deeper. */
export function Columns(props: TrendProps) {
	const { active, hovering, at, tabbable, last, setHover, focusMark, clearFocus } = usePeriods(
		props.bars,
	);
	return (
		<figure className="dd-drill-trend">
			<figcaption>
				{active && periodName(active)} <strong>{active?.text}</strong>
			</figcaption>
			<ol
				className="dd-drill-columns"
				data-hovering={hovering || undefined}
				onKeyDown={(event) => {
					move(event, tabbable, last);
				}}
			>
				<Marks
					{...props}
					at={at}
					tabbable={tabbable}
					setHover={setHover}
					focusMark={focusMark}
					clearFocus={clearFocus}
				/>
			</ol>
			<div className="dd-drill-axis" aria-hidden="true">
				<span>{props.bars[0]?.bar.name}</span>
				{props.bars.length > 1 ? <span>{props.bars.at(-1)?.bar.name}</span> : null}
			</div>
		</figure>
	);
}
