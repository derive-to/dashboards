import { ENGLISH, formatInstant, formatPeriod } from "@derive-to/dashboards-react";
import { isRefused, type StoredAnswer } from "./format";
import type { PageWords } from "./words";

/**
 * What a bound value says a pointer away: the dates its number covers and when it was
 * fetched. Its text is the filling step's, written as the number tile writes its headline;
 * the bundle adds only this. None for a refused answer, whose text says nothing to explain.
 */
export function valueTitle(
	stored: StoredAnswer,
	locale: string | undefined,
	words: PageWords,
): string | undefined {
	if (isRefused(stored)) return undefined;
	const { receipt } = stored;
	const zone = receipt.calendar.timezone;
	const period =
		receipt.range === undefined
			? words.allTime
			: formatPeriod(receipt.range, { locale, messages: ENGLISH }, zone);
	const fetched = words.fetched(formatInstant(stored.filledAt, locale, zone), stored.endpoint);
	return words.valueTitle(period, fetched);
}
