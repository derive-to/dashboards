import type { Clash, DateRange, StoredQuery } from "@derive-to/dashboards-core";
import useSWR from "swr";
import { fittingTitle } from "./builder/labels";
import { type Choice, clashKey } from "./clash-choices";
import { metaKey, useDashboards } from "./context";
import { useRangeText } from "./filters/context";
import type { Messages } from "./messages";
import type { Review } from "./review";

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** A date range among the values of a dashboard: days from and to, or a span that ends today. */
const isRange = (value: object): value is DateRange =>
	("from" in value && "to" in value) || ("last" in value && "unit" in value);

/** A value that is no object: nothing set, a yes or no, or itself. */
function plainText(value: unknown, messages: Messages): string {
	if (value === undefined || value === null || value === "") return messages.none;
	if (typeof value === "boolean") return value ? messages.yes : messages.no;
	return typeof value === "string" ? value : JSON.stringify(value);
}

/** A value of a dashboard in a few words, or none for one only its editor can show. */
function useValueText() {
	const { client, contextKey, messages } = useDashboards();
	const rangeText = useRangeText();
	const { data } = useSWR(metaKey(contextKey), () => client.meta());
	return (value: unknown): string | undefined => {
		if (!isObject(value)) return plainText(value, messages);
		if (isRange(value)) return rangeText(value);
		if (typeof value["label"] === "string") return value["label"];
		if (!Array.isArray(value["measures"]) || data === undefined) return undefined;
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a widget's query, which the document's schema checked
		return fittingTitle(data, value as unknown as StoredQuery);
	};
}

const named = (clash: Clash, messages: Messages) => {
	const what = messages.clashOf(clash.at);
	return clash.widget === undefined ? what : `“${clash.widget.title}”: ${what}`;
};

function One(props: { clash: Clash; review: Review; busy: boolean; who: string | undefined }) {
	const { clash, review, busy } = props;
	const { messages } = useDashboards();
	const text = useValueText();
	const chosen = review.choices.of(clash);
	const was = text(clash.was);
	const option = (choice: Choice, label: string, value: unknown) => {
		const said = text(value);
		return (
			<label>
				<input
					type="radio"
					name={clashKey(clash)}
					checked={chosen === choice}
					disabled={busy}
					onChange={() => {
						review.choices.pick(clash, choice);
					}}
				/>
				<span>
					{label}
					{said === undefined ? null : <b>{said}</b>}
				</span>
			</label>
		);
	};
	return (
		<li className="dd-refused">
			<fieldset className="dd-clash">
				<legend>{named(clash, messages)}</legend>
				{was === undefined ? null : (
					<p className="dd-tile-note">
						{messages.clashWas} {was}
					</p>
				)}
				{option("yours", messages.clashYours, clash.yours)}
				{option("theirs", props.who ?? messages.clashTheirs, clash.theirs)}
			</fieldset>
		</li>
	);
}

/** The values both the person and someone since changed: what each was, and whose stays. */
export function ClashList({ review, busy }: { review: Review; busy: boolean }) {
	const { messages, authorName } = useDashboards();
	const { preview } = review;
	const clashes = preview?.clashes ?? [];
	if (clashes.length === 0) return null;
	const author = preview?.publishedBy?.author;
	return (
		<section>
			<h4>{messages.bothChanged}</h4>
			<ul className="dd-changes">
				{clashes.map((clash) => (
					<One
						key={clashKey(clash)}
						clash={clash}
						review={review}
						busy={busy || review.settled}
						who={author === undefined ? undefined : authorName?.(author)}
					/>
				))}
			</ul>
		</section>
	);
}
