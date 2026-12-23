import {
	canonical,
	type DateRange,
	type Grain,
	type StoredQuery,
} from "@derive-to/dashboards-core";
import { useContext, useEffect, useRef, useState } from "react";
import { FavoriteFields, starred } from "../builder/Groups";
import { everyStatistic, fieldOptions, measureOptions } from "../builder/options";
import { unhinted } from "../builder/Picker";
import { RangeEditor } from "../builder/RangeEditor";
import { grainsOf, RANGES } from "../builder/ranges";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { Menu, type MenuAction } from "./Menu";
import { Pick } from "./Pick";
import type { SentencePick } from "./sentence";

// The menus behind the sentence's picks: the number, the grain, the dates and the split. Each
// choice is a change the builder makes (`b`), so the builder's rules hold for every one.

/** Past this many numbers, the number menu has a search. */
const SEARCH_PAST = 8;

/** A change made from a menu, then the menu closed. */
const andClose = (close: () => void, change: () => void) => () => {
	change();
	close();
};

type PickProps = { b: Builder; part: SentencePick; startsOpen?: boolean; onClose?: () => void };

/** The number: every measure by source, the current one ticked; another, a second, or none. */
export function NumberPick(props: PickProps & { onAddAnother: () => void }) {
	const { messages } = useDashboards();
	const { b, part } = props;
	const query = b.state.query;
	const options = everyStatistic(measureOptions(b.meta, query?.source, messages.exploreStartsNew));
	const current = query?.measures.find((m) => m.id === part.of)?.measure;
	const many = (query?.measures.length ?? 0) > 1;
	return (
		<Pick
			role={messages.explorePickRoles.measure}
			text={part.text}
			empty={part.empty === true}
			opens="menu"
			label={messages.explorePickRoles.measure}
			{...(props.startsOpen === true ? { startsOpen: true, name: messages.exploreAddNumber } : {})}
			{...(props.onClose === undefined ? {} : { onClose: props.onClose })}
		>
			{(close) => {
				const actions: MenuAction[] = [
					...(query === undefined || part.of === undefined
						? []
						: [
								{
									id: "add",
									label: messages.exploreAddNumber,
									onPick: andClose(close, props.onAddAnother),
								},
							]),
					...(many && part.of !== undefined
						? [
								{
									id: "remove",
									label: messages.exploreRemove,
									onPick: andClose(close, () => {
										b.removeMeasure(part.of ?? "");
									}),
								},
							]
						: []),
				];
				return (
					<Menu
						label={messages.explorePickRoles.measure}
						options={options}
						chosen={current === undefined ? [] : [current]}
						{...(options.length > SEARCH_PAST
							? {
									search: {
										placeholder: messages.exploreSearchNumbers,
										none: messages.exploreNoNumber,
									},
								}
							: {})}
						actions={actions}
						onPick={(member) => {
							close();
							if (part.of === undefined) b.addMeasure(member);
							else b.replaceMeasure(part.of, member);
						}}
					/>
				);
			}}
		</Pick>
	);
}

/** A grain's word with a capital, as a menu's entry starts: "By week". */
function useByItem() {
	const { messages } = useDashboards();
	return (grain: Grain) => messages.exploreBy(messages.grains[grain]);
}

/** The grain: in total, or by each grain the builder offers. */
export function GrainPick({ b, part }: PickProps) {
	const { messages } = useDashboards();
	const by = useByItem();
	const time = b.state.query?.time;
	const grains = time === undefined ? [] : grainsOf(time.range, time.grain);
	const options = [
		{ id: "total", label: messages.exploreInTotalItem, group: "" },
		...grains.map((g) => ({ id: g, label: by(g), group: "" })),
	];
	return (
		<Pick
			role={messages.explorePickRoles.grain}
			text={part.text}
			opens="menu"
			label={messages.exploreOverTime}
		>
			{(close) => (
				<Menu
					label={messages.exploreOverTime}
					heading={messages.exploreOverTime}
					options={options}
					chosen={[part.of ?? "total"]}
					onPick={(id) => {
						close();
						b.setTime({ grain: grains.find((g) => g === id) ?? "total" });
					}}
				/>
			)}
		</Pick>
	);
}

type Time = NonNullable<StoredQuery["time"]>;
/** Two ranges that are one range, in whatever order each was written. */
const same = (a: DateRange, b: DateRange) => canonical(a) === canonical(b);

/** The quick ranges and Custom, or the range editor once Custom is chosen. */
function RangeChoices({ b, time, close }: { b: Builder; time: Time; close: () => void }) {
	const { messages } = useDashboards();
	const preset = RANGES.findIndex((r) => same(time.range, r.range));
	const [custom, setCustom] = useState(false);
	const editor = useRef<HTMLDivElement>(null);
	// The menu's row under focus goes with the menu: focus moves into the editor in its place.
	useEffect(() => {
		if (custom) editor.current?.querySelector<HTMLElement>("select, input, button")?.focus();
	}, [custom]);
	if (custom)
		return (
			<div className="dd-explore-range" ref={editor}>
				<p className="dd-explore-menu-heading">{messages.exploreDates}</p>
				<RangeEditor
					range={time.range}
					onChange={(range) => {
						b.setTime({ range });
					}}
				/>
			</div>
		);
	const options = [
		...RANGES.map((r, i) => ({ id: String(i), label: messages.range(r.range), group: "" })),
		{ id: "custom", label: messages.exploreCustom, group: "" },
	];
	return (
		<Menu
			label={messages.exploreDates}
			heading={messages.exploreDates}
			options={options}
			chosen={[preset === -1 ? "custom" : String(preset)]}
			onPick={(id) => {
				const quick = RANGES[Number(id)];
				if (id === "custom" || quick === undefined) {
					setCustom(true);
					return;
				}
				close();
				// A quick range sets the grain it reads best at, as the builder's quick ranges do.
				b.setTime({
					range: quick.range,
					...(time.grain === undefined ? {} : { grain: quick.grain }),
				});
			}}
		/>
	);
}

/** The dates: the quick ranges, then Custom, which edits a range of its own in the same popover. */
export function RangePick({ b, part }: PickProps) {
	const { messages } = useDashboards();
	const time = b.state.query?.time;
	if (time === undefined) return null;
	return (
		<Pick
			role={messages.explorePickRoles.range}
			text={part.text}
			opens="menu"
			popRole="dialog"
			label={messages.exploreDates}
		>
			{(close) => <RangeChoices b={b} time={time} close={close} />}
		</Pick>
	);
}

/** The split: nothing, or a field, the host's favourites first; a second split, or none. */
export function SplitPick(props: PickProps & { index: number; onSplitAgain: () => void }) {
	const { messages } = useDashboards();
	const favorites = useContext(FavoriteFields);
	const { b, part, index } = props;
	const query = b.state.query;
	const groups = query?.dimensions ?? [];
	const current = groups.find((d) => d.id === part.of)?.member;
	// A field another split holds is not offered: two splits by one field are one split.
	const taken = new Set(groups.filter((d) => d.id !== part.of).map((d) => d.member));
	const fields = starred(
		unhinted(fieldOptions(b.meta, query?.source ?? "", "group")),
		favorites,
	).filter((f) => !taken.has(f.id));
	const options = [{ id: "", label: messages.exploreNothingItem, group: "" }, ...fields];
	const again = groups.length === 1 && part.of !== undefined && fields.length > 1;
	return (
		<Pick
			role={messages.explorePickRoles.split}
			text={part.text}
			empty={part.empty === true}
			opens="menu"
			label={messages.exploreSplitHeading}
			{...(props.startsOpen === true
				? { startsOpen: true, name: messages.exploreSplitSecond }
				: {})}
			{...(props.onClose === undefined ? {} : { onClose: props.onClose })}
		>
			{(close) => (
				<Menu
					label={messages.exploreSplitHeading}
					heading={messages.exploreSplitHeading}
					options={options}
					chosen={[current ?? ""]}
					search={{ placeholder: messages.searchOnlyFields, none: messages.exploreNoField }}
					actions={[
						...(again
							? [
									{
										id: "again",
										label: messages.exploreSplitSecond,
										onPick: andClose(close, props.onSplitAgain),
									},
								]
							: []),
						...(index > 0 && part.of !== undefined
							? [
									{
										id: "remove",
										label: messages.exploreRemove,
										onPick: andClose(close, () => {
											b.removeGroup(part.of ?? "");
										}),
									},
								]
							: []),
					]}
					onPick={(member) => {
						close();
						if (member === "") {
							if (part.of !== undefined) b.removeGroup(part.of);
						} else if (part.of === undefined) b.addGroup(member);
						else b.replaceGroup(part.of, member);
					}}
				/>
			)}
		</Pick>
	);
}
