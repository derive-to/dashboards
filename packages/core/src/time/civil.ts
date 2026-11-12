/**
 * Calendar arithmetic on the proleptic Gregorian calendar, with no `Date`: the core is pure,
 * and the same integer arithmetic is what the SQL dialects emit. Day 0 is 1970-01-01.
 */
export type Civil = { year: number; month: number; day: number };

const DAYS_PER_ERA = 146_097;

function floorDiv(a: number, b: number): number {
	return Math.floor(a / b);
}

export function isLeapYear(year: number): boolean {
	return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
	if (month === 2) return isLeapYear(year) ? 29 : 28;
	return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Days since 1970-01-01 for a civil date (Howard Hinnant's days_from_civil). */
export function daysFromCivil({ year, month, day }: Civil): number {
	const y = month <= 2 ? year - 1 : year;
	const era = floorDiv(y, 400);
	const yearOfEra = y - era * 400;
	const monthFromMarch = (month + 9) % 12;
	const dayOfYear = floorDiv(153 * monthFromMarch + 2, 5) + day - 1;
	const dayOfEra = yearOfEra * 365 + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100) + dayOfYear;
	return era * DAYS_PER_ERA + dayOfEra - 719_468;
}

/** The civil date of a day number (Howard Hinnant's civil_from_days). */
export function civilFromDays(days: number): Civil {
	const z = days + 719_468;
	const era = floorDiv(z, DAYS_PER_ERA);
	const dayOfEra = z - era * DAYS_PER_ERA;
	const yearOfEra = floorDiv(
		dayOfEra - floorDiv(dayOfEra, 1460) + floorDiv(dayOfEra, 36_524) - floorDiv(dayOfEra, 146_096),
		365,
	);
	const dayOfYear =
		dayOfEra - (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
	const monthFromMarch = floorDiv(5 * dayOfYear + 2, 153);
	const day = dayOfYear - floorDiv(153 * monthFromMarch + 2, 5) + 1;
	const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
	const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
	return { year, month, day };
}

/** 0 is Sunday, 6 is Saturday. 1970-01-01 was a Thursday. */
export function weekday(days: number): number {
	return ((days % 7) + 11) % 7;
}

/** Adds whole months, clamping the day to the end of a shorter month (Jan 31 + 1 is Feb 28). */
export function addMonths({ year, month, day }: Civil, months: number): Civil {
	const index = year * 12 + (month - 1) + months;
	const nextYear = floorDiv(index, 12);
	const nextMonth = index - nextYear * 12 + 1;
	return { year: nextYear, month: nextMonth, day: Math.min(day, daysInMonth(nextYear, nextMonth)) };
}
