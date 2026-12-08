import type { DateRange, Grain } from "@derive-to/dashboards-core";
import { type ReactElement, type ReactNode, useState } from "react";
import { useTest } from "../builder/Filters";
import type { Condition } from "../builder/filter-tree";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { useRangeText } from "../filters/context";
import { GrainPick, NumberPick, RangePick, SplitPick } from "./menus";
import { type Part, type SentencePick, type SentenceWords, sentenceOf } from "./sentence";

// The question as one sentence over the answer: "Show [Tasks] [by week] over the [last 90 days]
// split by [status]", then its filter line. Each pick opens its menu; a number or a split added
// from a menu comes in as an empty pick, open, and goes again if closed without a choice.

/** The sentence's words, from the host's messages. */
function useSentenceWords(b: Builder): SentenceWords {
	const { messages, locale } = useDashboards();
	const rangeText = useRangeText();
	const test = useTest(b);
	return {
		show: messages.exploreShow,
		and: messages.exploreAnd,
		aNumber: messages.exploreANumber,
		inTotal: messages.exploreInTotal,
		byGrain: (grain: Grain) => messages.exploreByGrain(messages.grains[grain]),
		rangeLead: messages.exploreRangeLead,
		rangeText: (range: DateRange) => {
			const text = rangeText(range);
			return "last" in range ? text.charAt(0).toLocaleLowerCase(locale) + text.slice(1) : text;
		},
		splitBy: messages.exploreSplitBy,
		nothing: messages.exploreNothing,
		only: messages.exploreOnly,
		addFilter: messages.exploreAddFilter,
		condition: (c: Condition) => `${b.labelOf(c.member)} ${test(c)}`,
		group: messages.exploreGroup,
		kept: messages.keptNested,
	};
}

type Adding = "measure" | "split" | undefined;

/** The parts with a space between each two, so the line reads, and wraps, as words. */
export const spaced = (parts: readonly ReactElement[]): ReactNode[] =>
	parts.flatMap((p, i) => (i === 0 ? [p] : [" ", p]));

/** The picks with an empty one, open, after the last of `role`: a number or a split being added. */
function withAdded(parts: readonly Part[], adding: Adding, and: string): Part[] {
	if (adding === undefined) return [...parts];
	const last = parts.findLastIndex((p) => p.kind === "pick" && p.role === adding);
	if (last === -1) return [...parts];
	const slot: Part = { kind: "pick", role: adding, text: "", empty: true };
	return [...parts.slice(0, last + 1), { kind: "word", text: and }, slot, ...parts.slice(last + 1)];
}

/** One pick of the question, by what it changes. */
function QuestionPick(props: {
	b: Builder;
	part: SentencePick;
	index: number;
	adding: Adding;
	setAdding: (a: Adding) => void;
}) {
	const { b, part, setAdding } = props;
	const fresh = part.empty === true && part.text === "";
	const opened = fresh
		? {
				startsOpen: true,
				onClose: () => {
					setAdding(undefined);
				},
			}
		: {};
	if (part.role === "measure")
		return (
			<NumberPick
				b={b}
				part={part}
				{...opened}
				onAddAnother={() => {
					setAdding("measure");
				}}
			/>
		);
	if (part.role === "grain") return <GrainPick b={b} part={part} />;
	if (part.role === "range") return <RangePick b={b} part={part} />;
	return (
		<SplitPick
			b={b}
			part={part}
			index={props.index}
			{...opened}
			onSplitAgain={() => {
				setAdding("split");
			}}
		/>
	);
}

/** The question line and, under it, what it is narrowed to (drawn by the page). */
export function Question({ b, parts }: { b: Builder; parts: readonly Part[] }) {
	const { messages } = useDashboards();
	const [adding, setAdding] = useState<Adding>();
	const shown = withAdded(parts, adding, messages.exploreAnd);
	// A pick is keyed by its place among the picks of its role, not by what it holds: a number
	// replaced is the same pick, so the button under the reader's focus stays.
	const places = new Map<string, number>();
	const placeOf = (role: string) => {
		const place = places.get(role) ?? 0;
		places.set(role, place + 1);
		return place;
	};
	return (
		<p className="dd-explore-question dd-explore-line">
			{spaced(
				shown.map((part, i) => {
					if (part.kind === "word")
						return (
							<span key={`w${String(i)}`} className="dd-explore-word">
								{part.text}
							</span>
						);
					const index = placeOf(part.role);
					return (
						<QuestionPick
							key={`${part.role}${String(index)}`}
							b={b}
							part={part}
							index={index}
							adding={adding}
							setAdding={setAdding}
						/>
					);
				}),
			)}
		</p>
	);
}

/** The sentence's two lines, as parts. */
export function useSentence(b: Builder) {
	return sentenceOf(b.state, b.meta, useSentenceWords(b));
}
