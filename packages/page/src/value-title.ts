import { ENGLISH, formatInstant, formatPeriod } from "@derive-to/dashboards-react";
import { isRefused, type StoredAnswer } from "./format";
import type { PageWords } from "./words";

/**
 * Why a value has no number, where its answer says why: the refusal's own words, or, for an
 * answer its reader may not see, what a tile says of one.
 */
export function unsaid(stored: StoredAnswer): string | undefined {
	if (isRefused(stored)) return stored.error.message;
	return stored.unreadable === true ? ENGLISH.noAccess : undefined;
}

/**
 * What a bound value says a pointer away: the dates its number covers and when it was
 * fetched. Its text is the filling step's, written as the number tile writes its headline;
 * the bundle adds only this. An answer its reader may not see says that instead. None for a
 * refused answer, whose text says nothing to explain.
 */
export function valueTitle(
	stored: StoredAnswer,
	locale: string | undefined,
	words: PageWords,
): string | undefined {
	if (isRefused(stored)) return undefined;
	if (stored.unreadable === true) return ENGLISH.noAccess;
	const { receipt } = stored;
	const zone = receipt.calendar.timezone;
	const period =
		receipt.range === undefined
			? words.allTime
			: formatPeriod(receipt.range, { locale, messages: ENGLISH }, zone);
	const fetched = words.fetched(formatInstant(stored.filledAt, locale, zone), stored.endpoint);
	return words.valueTitle(period, fetched);
}
