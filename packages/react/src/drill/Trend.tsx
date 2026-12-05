import { type KeyboardEvent, memo, type ReactNode, useCallback, useMemo, useState } from "react";
import { useTapPreview } from "../touch";
import type { Bar } from "./Bars";
import { ENGLISH_DRILL, RECORD_PAGES } from "./words";

type Period = { bar: Bar; selection?: string | undefined };
type TrendProps = {
	bars: Period[];
	onOpen: (selection: string) => void;
	/** What the columns are a picture of, at the start of the line that names a period. */
	title?: ReactNode;
	details?: string;
	limitNote?: string | undefined;
	pages?: Pick<typeof RECORD_PAGES, "previous" | "next"> | undefined;
	/**
	 * The column a drill is of, by its place: it is the one named until another is pointed at,
	 * and is marked (`data-held`) so a stylesheet draws it at full strength among the others.
	 */
	held?: number | undefined;
};

const periodName = (bar: Bar) => (bar.note === undefined ? bar.name : `${bar.name} · ${bar.note}`);

type MarkProps = Period & {
	index: number;
	onOpen: TrendProps["onOpen"];
	/** The touch model (`touch.ts`): a finger's first tap shows the period, the second opens it. */
	tap: (index: number, open: () => void) => void;
	active: boolean;
	held: boolean;
	tabIndex: number;
	onFocus: (index: number) => void;
	onHover: (index?: number) => void;
};

/** Only the previously focused mark and the newly focused one change when an arrow is pressed. */
const Mark = memo(function Mark(props: MarkProps) {
	const { bar, selection, index } = props;
	const inspect = (event: { pointerType: string }) => {
		if (event.pointerType !== "touch") props.onHover(index);
	};
	const label = `${periodName(bar)}, ${bar.text}`;
	const column = (
		<span
			className="dd-drill-column"
			data-negative={bar.negative}
			data-partial={bar.note !== undefined || undefined}
			style={{ blockSize: `${Math.max(bar.width, 2)}%` }}
		/>
	);
	return (
		<li
			data-index={index}
			data-active={props.active}
			data-held={props.held || undefined}
			onFocus={() => {
				props.onFocus(index);
			}}
			onPointerEnter={inspect}
			onPointerMove={inspect}
			onPointerLeave={() => {
				props.onHover();
			}}
		>
			{selection === undefined ? (
				<span role="img" aria-label={label} tabIndex={props.tabIndex}>
					{column}
				</span>
			) : (
				<button
					type="button"
					aria-label={label}
					tabIndex={props.tabIndex}
					onClick={(event) => {
						event.currentTarget.focus({ preventScroll: true });
						props.tap(index, () => {
							props.onOpen(selection);
						});
					}}
				>
					{column}
				</button>
			)}
		</li>
	);
});

const Marks = memo(function Marks(
	props: TrendProps & {
		active: number;
		entry: number;
		onFocus: MarkProps["onFocus"];
		onHover: MarkProps["onHover"];
		tap: MarkProps["tap"];
	},
) {
	return props.bars.map((period, i) => (
		<Mark
			// biome-ignore lint/suspicious/noArrayIndexKey: a page's buckets are in time order.
			key={i}
			{...period}
			index={i}
			active={i === props.active}
			held={i === props.held}
			tabIndex={i === props.entry ? 0 : -1}
			onOpen={props.onOpen}
			tap={props.tap}
			onHover={props.onHover}
			onFocus={props.onFocus}
		/>
	));
});

function move(event: KeyboardEvent<HTMLOListElement>, entry: number, last: number) {
	const backward = getComputedStyle(event.currentTarget).direction === "rtl" ? 1 : -1;
	const destinations: Record<string, number> = {
		ArrowLeft: entry + backward,
		ArrowRight: entry - backward,
		Home: 0,
		End: last,
	};
	const next = destinations[event.key];
	if (next === undefined) return false;
	event.preventDefault();
	event.currentTarget.children[Math.max(0, Math.min(last, next))]
		?.querySelector<HTMLElement>("[tabindex]")
		?.focus();
	return true;
}

function usePeriods(bars: Period[], held: number | undefined) {
	const [hover, setHover] = useState<number>();
	const [focus, setFocus] = useState<number>();
	const [entry, setEntry] = useState<number>();
	const last = bars.length - 1;
	// Without a column held, the readout starts on the last whole period with a value: a period
	// still running, or an empty last day, is not what a reader opened Over time to see.
	const complete = useMemo(() => {
		const whole = bars.findLastIndex(({ bar }) => bar.note === undefined && bar.width > 0);
		return whole < 0 ? bars.findLastIndex(({ bar }) => bar.note === undefined) : whole;
	}, [bars]);
	const initial = held ?? (complete < 0 ? last : complete);
	const at = Math.min(focus ?? initial, last);
	return {
		active: bars[Math.min(hover ?? at, last)]?.bar,
		at,
		hovering: hover !== undefined,
		entry: Math.min(entry ?? initial, last),
		setHover,
		setFocus,
		focusMark: useCallback((index: number) => {
			setHover(undefined);
			setEntry(index);
			setFocus(index);
		}, []),
	};
}

function Axis({ bars }: Pick<TrendProps, "bars">) {
	return (
		<div className="dd-drill-axis" aria-hidden="true">
			<span>{bars[0]?.bar.name}</span>
			{bars.length > 1 && <span>{bars.at(-1)?.bar.name}</span>}
		</div>
	);
}

/**
 * The largest value drawn, written at the end of a line across the chart's top, so a column's
 * height can be read against it. Nothing where every value is below nothing.
 */
function Top({ bars }: Pick<TrendProps, "bars">) {
	const tallest = bars
		.map(({ bar }) => bar)
		.filter((bar) => !bar.negative)
		.toSorted((a, b) => b.width - a.width)[0];
	if (tallest === undefined) return null;
	return (
		<p className="dd-drill-top" aria-hidden="true">
			{tallest.text}
		</p>
	);
}

function TrendPage(props: TrendProps) {
	const p = usePeriods(props.bars, props.held);
	const { shown: selected, handlers, tap } = useTapPreview<number>();
	const touched = selected === null ? undefined : props.bars[selected];
	const selection = touched?.bar === p.active ? touched?.selection : undefined;
	return (
		<figure className="dd-drill-trend">
			<figcaption>
				{props.title}
				<span className="dd-drill-trend-at">
					{p.active && periodName(p.active)} <strong>{p.active?.text}</strong>
				</span>
				{selection !== undefined && (
					<button
						type="button"
						className="dd-button dd-quiet"
						onClick={() => {
							props.onOpen(selection);
						}}
					>
						{props.details ?? ENGLISH_DRILL.drillHint}
					</button>
				)}
			</figcaption>
			<Top bars={props.bars} />
			<ol
				className="dd-drill-columns"
				style={{ columnGap: `min(2px, ${30 / Math.max(1, props.bars.length)}%)` }}
				data-hovering={p.hovering || undefined}
				{...handlers}
				onBlur={(e) => {
					if (!e.currentTarget.contains(e.relatedTarget) && selected === null)
						p.setFocus(undefined);
				}}
				onKeyDown={(e) => {
					if (move(e, p.entry, props.bars.length - 1)) p.setHover(undefined);
				}}
			>
				<Marks
					{...props}
					active={p.at}
					entry={p.entry}
					onHover={p.setHover}
					onFocus={p.focusMark}
					tap={tap}
				/>
			</ol>
			<Axis bars={props.bars} />
		</figure>
	);
}

const PAGE_SIZE = 400;

/** Show the latest periods first. Longer answers remain browsable at their original grain and scale. */
export function Columns(props: TrendProps) {
	const [back, setBack] = useState(0);
	const last = Math.max(0, Math.ceil(props.bars.length / PAGE_SIZE) - 1);
	const page = Math.max(0, last - back);
	const end = props.bars.length - (last - page) * PAGE_SIZE;
	const bars = useMemo(
		() => (last === 0 ? props.bars : props.bars.slice(Math.max(0, end - PAGE_SIZE), end)),
		[props.bars, end, last],
	);
	const words = props.pages ?? RECORD_PAGES;
	return (
		<>
			<TrendPage key={page} {...props} bars={bars} />
			{props.limitNote !== undefined && <p className="dd-tile-note">{props.limitNote}</p>}
			{last > 0 && (
				<div className="dd-record-pager">
					<button
						type="button"
						aria-disabled={page === 0}
						onClick={() => {
							setBack(last - Math.max(0, page - 1));
						}}
					>
						{words.previous}
					</button>
					<button
						type="button"
						aria-disabled={page === last}
						onClick={() => {
							setBack(last - Math.min(last, page + 1));
						}}
					>
						{words.next}
					</button>
				</div>
			)}
		</>
	);
}
