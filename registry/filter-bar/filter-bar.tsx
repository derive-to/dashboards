// Derive Dashboards filter bar, a shadcn/ui registry item:
//
//   npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json
//
// Then give it to the provider: <DashboardsProvider components={{ FilterBar: DashboardFilterBar }}>.
// It reads each field's type, value tones, number buckets and unit from your model, so it needs no
// configuration. `icons` and `renderMark` let you add your own. Built on Button, Popover, Command and
// Calendar; the chip follows the Linear-style anatomy of bazza/ui's filters: field, operator,
// values, remove.
"use client";

import { cn } from "cn";
import type { Control, DateRange, MetaMember, Op, Picks, Primitive } from "derive-dashboards/core";
import { type FilterBarProps, useControlValues, useFilterFields } from "derive-dashboards/react";
import {
	ArrowLeft,
	CalendarDays,
	Check,
	ChevronDown,
	Hash,
	ListFilter,
	type LucideIcon,
	RotateCcw,
	ToggleLeft,
	X,
} from "lucide-react";
import {
	type ComponentProps,
	type ComponentType,
	createContext,
	type KeyboardEvent,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import type { DateRange as DayRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type FilterControl = Extract<Control, { kind: "filter" }>;
type DateControl = Extract<Control, { kind: "date_range" }>;
type ValuePick = { op: Op; values: readonly Primitive[] };
type RelativeRange = Extract<DateRange, { last: number }>;
type Icon = LucideIcon | ComponentType<{ className?: string }>;

/** What a host may add. Everything else comes from the model. */
export type DashboardFilterBarOptions = {
	/** An icon per control id; by default one per field type. */
	icons?: Readonly<Record<string, Icon>>;
	/**
	 * Drawn before a value in lists and chips, such as a person's avatar. Return undefined to keep
	 * the default: a dot in the value's tone from the model.
	 */
	renderMark?: (control: Control, value: Primitive) => ReactNode;
	/** A value as words. By default yes or no for booleans, and the value with a capital first. */
	formatValue?: (control: Control, value: Primitive) => string | undefined;
};

/* ---------------------------------------------------------------- what the model says */

type Fields = Readonly<Record<string, MetaMember | undefined>>;
const Ctx = createContext<{
	fields: Fields;
	options: DashboardFilterBarOptions;
	timezone?: string | undefined;
}>({
	fields: {},
	options: {},
});
const useBar = () => useContext(Ctx);

const NUMBER_TYPES = new Set(["number", "int", "decimal"]);
const NUMBER_OPS = new Set<Op>(["between", "gte", "gt", "lt", "lte"]);
/** A filter that takes a number range: a number field, or a control that only offers ranges. */
function isNumber(control: FilterControl, fields: Fields): boolean {
	const type = fields[control.id]?.type;
	if (type !== undefined) return NUMBER_TYPES.has(type);
	return control.ops.length > 0 && control.ops.every((op) => NUMBER_OPS.has(op));
}

function iconOf(control: Control, fields: Fields, icons?: Readonly<Record<string, Icon>>): Icon {
	const own = icons?.[control.id];
	if (own !== undefined) return own;
	if (control.kind === "date_range") return CalendarDays;
	if (control.kind !== "filter") return ListFilter;
	if (isNumber(control, fields)) return Hash;
	if (fields[control.id]?.type === "boolean") return ToggleLeft;
	return ListFilter;
}

const TONE_CLASS: Record<string, string> = {
	positive: "bg-emerald-500",
	warning: "bg-amber-500",
	negative: "bg-red-500",
	neutral: "bg-muted-foreground/50",
};

/** Words that find the date control in the menu, besides its label. */
const DATE_WORDS = ["date", "dates", "when", "time", "range"];

function Kbd({ className, ...props }: ComponentProps<"kbd">) {
	return (
		<kbd
			className={cn(
				"pointer-events-none inline-flex h-4 min-w-4 select-none items-center justify-center rounded border bg-muted px-1 font-medium font-sans text-[10px] text-muted-foreground",
				className,
			)}
			{...props}
		/>
	);
}

/* ---------------------------------------------------------------- words */

function defaultFormat(_control: Control, v: Primitive): string {
	if (v === null) return "None";
	if (typeof v === "boolean") return v ? "Yes" : "No";
	const s = String(v);
	return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}
function useFormat() {
	const { options } = useBar();
	const own = options.formatValue;
	return own === undefined
		? defaultFormat
		: (control: Control, v: Primitive) => own(control, v) ?? defaultFormat(control, v);
}
const NEGATIVE = new Set<Op>(["notEquals", "notIn", "set"]);
/** A pick on "None": the field is empty (notSet), or with "is not", has any value (set). */
const isNone = (pick: ValuePick) => pick.op === "set" || pick.op === "notSet";
/** Whether a control offers "None": its operators include the null tests. */
const offersNone = (control: FilterControl) => control.ops.some((op) => op === "notSet");
const nonePick = (negative: boolean): ValuePick => ({
	op: negative ? "set" : "notSet",
	values: [],
});
/** The values a pick shows as chosen: None stands for itself. */
const chosenOf = (pick: ValuePick | undefined): readonly Primitive[] =>
	pick === undefined ? [] : isNone(pick) ? [null] : pick.values;
const isNegative = (op: Op) => NEGATIVE.has(op);
const opWords = (negative: boolean, many: boolean) =>
	negative ? (many ? "is none of" : "is not") : many ? "is any of" : "is";
const listText = (control: Control, values: readonly Primitive[], format = defaultFormat) =>
	values.map((v) => format(control, v)).join(", ");

function valuePick(negative: boolean, values: readonly Primitive[]): ValuePick {
	if (negative) return { op: values.length > 1 ? "notIn" : "notEquals", values };
	return { op: values.length > 1 ? "in" : "equals", values };
}

/* Dates. The bar does no range arithmetic: relative ranges are named, and a calendar pick is
   sent as plain days ("2026-10-01" to "2026-10-11", end excluded), which the server resolves
   in the dashboard's own time zone. */
const dayText = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dayYearText = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	year: "numeric",
});
const isoDay = (d: Date) =>
	`${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** A plain day ("2026-10-01") as a local date at noon, so no zone can move it. */
const fromIsoDay = (s: string) => {
	const [y, m, d] = s.slice(0, 10).split("-").map(Number);
	return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
};
const addDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
/** A relative range in words: "This month" runs to now, "Last month" is the whole one before. */
function relativeLabel(r: RelativeRange): string {
	const units = `${String(r.last)} ${r.unit}s`;
	if (r.includeCurrent)
		return r.last === 1 ? (r.unit === "day" ? "Today" : `This ${r.unit}`) : `Last ${units}`;
	if (r.last === 1) return r.unit === "day" ? "Yesterday" : `Last ${r.unit}`;
	return `Previous ${units}`;
}
/** An explicit range's days, the excluded end shown as the last day included. */
function explicitDays(r: Extract<DateRange, { from: string }>): { first: Date; last: Date } {
	return { first: fromIsoDay(r.from), last: addDays(fromIsoDay(r.to), -1) };
}
const daysLabel = (first: Date, last: Date) =>
	`${dayText.format(first)} – ${dayYearText.format(last)}`;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const instantText = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const rangeLabel = (r: DateRange) => {
	if (!("from" in r)) return relativeLabel(r);
	// Plain days, as the calendar writes them, read as days; times with an offset (from a link or
	// an agent) are instants and read in the viewer's clock.
	if (DAY_ONLY.test(r.from) && DAY_ONLY.test(r.to)) {
		const { first, last } = explicitDays(r);
		return daysLabel(first, last);
	}
	return `${instantText.format(new Date(r.from))} – ${instantText.format(new Date(r.to))}`;
};
/** Shown when no date is picked: each widget keeps the range it was built with. */
const NO_DATES = "Each widget's own";

function useNarrow() {
	const [narrow, setNarrow] = useState(
		() => globalThis.matchMedia?.("(max-width: 640px)").matches ?? false,
	);
	useEffect(() => {
		const media = globalThis.matchMedia?.("(max-width: 640px)");
		if (media === undefined) return;
		const on = () => {
			setNarrow(media.matches);
		};
		media.addEventListener("change", on);
		return () => {
			media.removeEventListener("change", on);
		};
	}, []);
	return narrow;
}

/* ---------------------------------------------------------------- the chip */

const SEGMENT =
	"inline-flex items-center gap-1.5 px-2 outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset";

/**
 * One filter: field, operator, values and remove, each its own target, read as one group. It
 * sits inside its control's popover, whose picker stays mounted while the chip changes.
 */
function ChipFrame({
	icon: Icon,
	label,
	summary,
	operator,
	value,
	valueLabel,
	onRemove,
}: {
	icon: LucideIcon;
	label: string;
	summary: string;
	operator?: ReactNode;
	value: ReactNode;
	valueLabel: string;
	onRemove?: () => void;
}) {
	return (
		<fieldset
			aria-label={summary}
			className="m-0 inline-flex h-7 min-w-0 items-stretch overflow-hidden rounded-md border border-border bg-background p-0 text-[13px] shadow-xs"
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={`${label} filter`}
					className={cn(SEGMENT, "text-muted-foreground")}
				>
					<Icon className="size-3.5" aria-hidden />
					<span className="font-medium text-foreground">{label}</span>
				</button>
			</PopoverTrigger>
			{operator}
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={valueLabel}
					className={cn(SEGMENT, "border-border border-l font-medium")}
				>
					{value}
				</button>
			</PopoverTrigger>
			{onRemove === undefined ? null : (
				<button
					type="button"
					aria-label={`Remove ${label} filter`}
					onClick={onRemove}
					className={cn(SEGMENT, "border-border border-l px-1.5 text-muted-foreground")}
				>
					<X className="size-3.5" aria-hidden />
				</button>
			)}
		</fieldset>
	);
}

/** The operator as its own small menu: what it is now, and the other choice beside it. */
function OperatorMenu({
	label,
	pick,
	onChange,
}: {
	label: string;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const [open, setOpen] = useState(false);
	const negative = isNegative(pick.op);
	const many = pick.values.length > 1;
	const now = opWords(negative, many);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={`${label} operator: ${now}. Change`}
					className={cn(
						SEGMENT,
						"gap-0.5 border-border border-l text-muted-foreground hover:text-foreground",
					)}
				>
					{now}
					<ChevronDown className="size-3 opacity-60" aria-hidden />
				</button>
			</PopoverTrigger>
			<PopoverContent className="dd-fb w-40 p-1" role="menu" aria-label={`${label} operator`}>
				{[false, true].map((neg) => (
					<button
						key={String(neg)}
						type="button"
						role="menuitemradio"
						aria-checked={neg === negative}
						onClick={() => {
							onChange(neg);
							setOpen(false);
						}}
						className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
					>
						{opWords(neg, many)}
						{neg === negative ? <Check className="size-3.5" aria-hidden /> : null}
					</button>
				))}
			</PopoverContent>
		</Popover>
	);
}

/** What sits before a value: the host's mark, else a dot in the value's tone from the model. */
function Mark({ control, value }: { control: Control; value: Primitive }) {
	const { fields, options } = useBar();
	const own = options.renderMark?.(control, value);
	if (own !== undefined) return <>{own}</>;
	const tones = fields[control.id]?.tones;
	if (tones === undefined) return null;
	const tone = tones[String(value)] ?? "neutral";
	return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", TONE_CLASS[tone])} />;
}

function ValuesSummary({ control, values }: { control: Control; values: readonly Primitive[] }) {
	const format = useFormat();
	const [first] = values;
	if (first === undefined) return null;
	return (
		<>
			<span className="flex -space-x-0.5">
				{values.slice(0, 3).map((v) => (
					<Mark key={String(v)} control={control} value={v} />
				))}
			</span>
			<span>{format(control, first)}</span>
			{values.length > 1 ? (
				<span className="text-muted-foreground">+{String(values.length - 1)}</span>
			) : null}
		</>
	);
}

/* ---------------------------------------------------------------- pickers */

/**
 * A searchable multi-select listbox. Its options say whether each value is chosen
 * (`aria-selected`), the active row is separate (`aria-activedescendant`), the order stays put
 * while it is open, and results that no longer match what is typed are never offered.
 */
function ValueList({
	control,
	chosen,
	onToggle,
	onClear,
	onBack,
	header,
}: {
	control: FilterControl;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
	onClear: () => void;
	onBack?: () => void;
	header?: ReactNode;
}) {
	const id = useId();
	const format = useFormat();
	const [search, setSearch] = useState("");
	const [debounced, setDebounced] = useState("");
	useEffect(() => {
		const t = setTimeout(() => {
			setDebounced(search);
		}, 150);
		return () => {
			clearTimeout(t);
		};
	}, [search]);
	const { values, loading } = useControlValues(control, { search: debounced, limit: 50 });
	// The values chosen when the list opened stay on top; later choices stay where they are.
	const [pinned] = useState(() => chosen);
	const needle = search.trim().toLowerCase();
	const shown = useMemo(() => {
		const matches = (v: Primitive) =>
			(v !== null || offersNone(control)) && format(control, v).toLowerCase().includes(needle);
		const rest = values.filter((v) => !pinned.includes(v));
		return [...pinned, ...rest].filter(matches);
	}, [values, pinned, needle, format, control]);
	const pending = search !== debounced || loading;
	const [active, setActive] = useState(0);
	// A new search starts at the first match (set while rendering, so no frame shows a stale row).
	const [searched, setSearched] = useState(needle);
	if (searched !== needle) {
		setSearched(needle);
		setActive(0);
	}
	const current = shown[Math.min(active, shown.length - 1)];
	const optionId = (i: number) => `${id}-o${String(i)}`;
	const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown") {
			e.preventDefault();
			setActive((a) => Math.min(a + 1, shown.length - 1));
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			setActive((a) => Math.max(a - 1, 0));
		} else if (e.key === "Enter") {
			e.preventDefault();
			if (current !== undefined) onToggle(current);
		} else if (e.key === "Backspace" && search === "" && onBack !== undefined) {
			e.preventDefault();
			onBack();
		}
	};
	return (
		<div className="flex flex-col text-[13px]">
			{header}
			<div className="flex h-9 items-center gap-2 border-border border-b px-3">
				<input
					// biome-ignore lint/a11y/noAutofocus: the picker opens to type into
					autoFocus
					role="combobox"
					aria-expanded
					aria-controls={`${id}-list`}
					aria-activedescendant={
						current === undefined ? undefined : optionId(shown.indexOf(current))
					}
					aria-label={`Search ${control.label.toLowerCase()}`}
					value={search}
					onChange={(e) => {
						setSearch(e.target.value);
					}}
					onKeyDown={onKey}
					placeholder={`Search ${control.label.toLowerCase()}…`}
					className="h-9 w-full bg-transparent outline-none placeholder:text-muted-foreground"
				/>
			</div>
			<div
				id={`${id}-list`}
				role="listbox"
				aria-multiselectable
				aria-label={`${control.label} values`}
				aria-busy={pending}
				className="max-h-72 overflow-y-auto p-1"
			>
				{shown.length === 0 ? (
					<div className="py-6 text-center text-muted-foreground">
						{pending ? "Searching…" : `No ${control.label.toLowerCase()} matches “${search}”`}
					</div>
				) : (
					shown.map((v, i) => {
						const on = chosen.includes(v);
						return (
							// biome-ignore lint/a11y/useKeyWithClickEvents: the combobox input above drives the keyboard (aria-activedescendant)
							<div
								key={String(v)}
								id={optionId(i)}
								role="option"
								aria-selected={on}
								tabIndex={-1}
								data-active={i === active || undefined}
								onMouseMove={() => {
									setActive(i);
								}}
								onMouseDown={(e) => {
									e.preventDefault();
								}}
								onClick={() => {
									onToggle(v);
								}}
								className="flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 data-[active]:bg-accent"
							>
								<span
									aria-hidden
									className={cn(
										"flex size-3.5 items-center justify-center rounded-[4px] border",
										on ? "border-primary bg-primary text-primary-foreground" : "border-input",
									)}
								>
									{on ? <Check className="size-2.5" strokeWidth={3} /> : null}
								</span>
								<Mark control={control} value={v} />
								<span className="truncate">{format(control, v)}</span>
							</div>
						);
					})
				)}
			</div>
			<div
				className="flex items-center justify-between border-border border-t px-3 py-2 text-[12px] text-muted-foreground"
				role="status"
			>
				<span>
					{pending && shown.length > 0
						? "Searching…"
						: chosen.length === 0
							? "Any value"
							: `${String(chosen.length)} selected`}
				</span>
				{chosen.length === 0 ? null : (
					<button type="button" className="hover:text-foreground" onClick={onClear}>
						Clear
					</button>
				)}
			</div>
		</div>
	);
}

function PresetList({
	control,
	pick,
	onPick,
	extra,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
	extra?: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-0.5 p-1.5">
			{control.presets.map((p) => {
				const on = pick !== undefined && JSON.stringify(pick) === JSON.stringify(p);
				return (
					<button
						key={relativeLabel(p)}
						type="button"
						aria-pressed={on}
						onClick={() => {
							onPick(p);
						}}
						className={cn(
							"flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
							on && "bg-accent font-medium",
						)}
					>
						{relativeLabel(p)}
						{on ? <Check className="size-3.5" aria-hidden /> : null}
					</button>
				);
			})}
			<div className="my-1 h-px bg-border" />
			<button
				type="button"
				onClick={() => {
					onPick(undefined);
				}}
				className="rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
			>
				{NO_DATES}
			</button>
			{extra}
		</div>
	);
}

/** Presets on the left, a calendar on the right (one month on a phone), the chosen days below. */
function DatePicker({
	control,
	pick,
	onPick,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
}) {
	const narrow = useNarrow();
	const { timezone } = useBar();
	const zone = timezone === undefined ? "the dashboard's time zone" : timezone.replaceAll("_", " ");
	const zoneLine = `Days in ${zone}`;
	const initial =
		pick !== undefined && "from" in pick && DAY_ONLY.test(pick.from) && DAY_ONLY.test(pick.to)
			? (() => {
					const { first, last } = explicitDays(pick);
					return { from: first, to: last };
				})()
			: undefined;
	const [days, setDays] = useState<DayRange | undefined>(initial);
	const custom = days?.from !== undefined && days.to !== undefined;
	return (
		<div className="flex flex-col sm:flex-row">
			<div className="border-border sm:w-40 sm:border-r">
				<PresetList control={control} pick={pick} onPick={onPick} />
			</div>
			<div className="flex flex-col">
				<Calendar
					mode="range"
					numberOfMonths={narrow ? 1 : 2}
					selected={days}
					onSelect={setDays}
					defaultMonth={initial?.from ?? addDays(new Date(), narrow ? 0 : -30)}
					disabled={{ after: new Date() }}
				/>
				<div className="flex items-center justify-between gap-3 border-border border-t px-3 py-2 text-[12px] text-muted-foreground">
					<span role="status" className="flex flex-col">
						<span>
							{custom && days.from && days.to
								? daysLabel(days.from, days.to)
								: pick === undefined
									? "Pick a first and a last day"
									: rangeLabel(pick)}
						</span>
						<span className="text-[11px]">{zoneLine}</span>
					</span>
					<Button
						size="sm"
						disabled={!custom}
						onClick={() => {
							if (days?.from === undefined || days.to === undefined) return;
							onPick({ from: isoDay(days.from), to: isoDay(addDays(days.to, 1)) });
						}}
					>
						Apply
					</Button>
				</div>
			</div>
		</div>
	);
}

/** A number range: quick picks from the model's buckets, or your own bounds, checked. */
function NumberPicker({
	control,
	pick,
	onPick,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
}) {
	const field = useBar().fields[control.id];
	const spec = {
		unit: field?.unit ?? "",
		noun: control.label.toLowerCase(),
		edges: field?.buckets ?? [],
	};
	const [lo, hi] = spec.edges;
	const quick: { label: string; pick: ValuePick }[] =
		lo === undefined || hi === undefined
			? []
			: [
					{ label: `Under ${String(lo)}${unitText(spec.unit)}`, pick: { op: "lt", values: [lo] } },
					{
						label: `${String(lo)} to ${String(hi)}${unitText(spec.unit)}`,
						pick: { op: "between", values: [lo, hi] },
					},
					{
						label: `${String(hi)}${unitText(spec.unit)} or more`,
						pick: { op: "gte", values: [hi] },
					},
				];
	const [min, setMin] = useState(
		pick?.op === "between" || pick?.op === "gte" ? String(pick.values[0]) : "",
	);
	const [max, setMax] = useState(
		pick?.op === "between"
			? String(pick.values[1])
			: pick?.op === "lt"
				? String(pick.values[0])
				: "",
	);
	const a = min.trim() === "" ? undefined : Number(min);
	const b = max.trim() === "" ? undefined : Number(max);
	const problem =
		(a !== undefined && Number.isNaN(a)) || (b !== undefined && Number.isNaN(b))
			? "Enter numbers only."
			: a !== undefined && b !== undefined && a > b
				? "The minimum must be no more than the maximum."
				: undefined;
	const errorId = useId();
	const apply = () => {
		if (problem !== undefined) return;
		if (a !== undefined && b !== undefined) onPick({ op: "between", values: [a, b] });
		else if (a !== undefined) onPick({ op: "gte", values: [a] });
		else if (b !== undefined) onPick({ op: "lt", values: [b] });
		else onPick(undefined);
	};
	const input =
		"h-8 w-full rounded-md border border-input bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-[invalid=true]:border-destructive";
	return (
		<div className="flex flex-col gap-2 p-2">
			<div className="flex flex-col gap-0.5">
				{quick.map((q) => {
					const on = JSON.stringify(q.pick) === JSON.stringify(pick);
					return (
						<button
							key={q.label}
							type="button"
							aria-pressed={on}
							onClick={() => {
								onPick(q.pick);
							}}
							className={cn(
								"flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
								on && "bg-accent font-medium",
							)}
						>
							{q.label}
							{on ? <Check className="size-3.5" aria-hidden /> : null}
						</button>
					);
				})}
			</div>
			<div className="h-px bg-border" />
			<div className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground">
				<input
					className={input}
					inputMode="decimal"
					aria-label={`Minimum ${spec.noun}`}
					aria-invalid={problem !== undefined}
					aria-describedby={problem === undefined ? undefined : errorId}
					placeholder="Min"
					value={min}
					onChange={(e) => {
						setMin(e.target.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") apply();
					}}
				/>
				<span>to</span>
				<input
					className={input}
					inputMode="decimal"
					aria-label={`Maximum ${spec.noun}`}
					aria-invalid={problem !== undefined}
					aria-describedby={problem === undefined ? undefined : errorId}
					placeholder="Max"
					value={max}
					onChange={(e) => {
						setMax(e.target.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") apply();
					}}
				/>
				<span>{spec.unit}</span>
			</div>
			{problem === undefined ? null : (
				<p id={errorId} role="alert" className="px-1 text-[12px] text-destructive">
					{problem}
				</p>
			)}
			<Button size="sm" onClick={apply} disabled={problem !== undefined}>
				Apply
			</Button>
		</div>
	);
}

const unitText = (unit: string) => (unit === "" ? "" : ` ${unit}`);

function numberText(pick: ValuePick, unit: string): string {
	const [a, b] = pick.values;
	const u = unitText(unit);
	if (pick.op === "between") return `${String(a)}–${String(b)}${u}`;
	if (pick.op === "gte" || pick.op === "gt") return `≥ ${String(a)}${u}`;
	return `< ${String(a)}${u}`;
}

/* ---------------------------------------------------------------- one control as a chip */

type OpenProps = { open: boolean; setOpen: (open: boolean) => void };

function DateChip({
	control,
	pick,
	onPick,
	open,
	setOpen,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
} & OpenProps) {
	const text = pick === undefined ? NO_DATES : rangeLabel(pick);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<ChipFrame
				icon={CalendarDays}
				label={control.label}
				summary={`${control.label}: ${text}`}
				valueLabel={`Change ${control.label} dates: ${text}`}
				value={
					<>
						<span className={pick === undefined ? "font-normal text-muted-foreground" : ""}>
							{text}
						</span>
						<ChevronDown className="size-3 text-muted-foreground" aria-hidden />
					</>
				}
				{...(pick === undefined
					? {}
					: {
							onRemove: () => {
								onPick(undefined);
							},
						})}
			/>
			<PopoverContent className="dd-fb w-auto max-w-[calc(100vw-16px)] p-0">
				<DatePicker
					control={control}
					pick={pick}
					onPick={(r) => {
						onPick(r);
						setOpen(false);
					}}
				/>
			</PopoverContent>
		</Popover>
	);
}

/**
 * A filter control: a quiet button while nothing is set, a chip once it is. Both sit in one
 * popover, so the picker keeps its search, order and place when the first value turns one into
 * the other.
 */
function FilterChip({
	control,
	pick,
	onPick,
	open,
	setOpen,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
} & OpenProps) {
	const { fields, options } = useBar();
	const format = useFormat();
	const Icon = iconOf(control, fields, options.icons);
	const number = isNumber(control, fields);
	const negative = pick !== undefined && isNegative(pick.op);
	const chosen = chosenOf(pick);
	const remove = () => {
		onPick(undefined);
	};
	let trigger: ReactNode;
	if (pick === undefined)
		trigger = (
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={`Filter by ${control.label}`}
					// On a phone the unset pinned filters live in the Filter menu, so the bar stays short.
					className="hidden h-7 items-center gap-1.5 rounded-md border border-border border-dashed px-2 text-[13px] text-foreground/70 outline-none hover:border-solid hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:inline-flex"
				>
					<Icon className="size-3.5" aria-hidden />
					{control.label}
				</button>
			</PopoverTrigger>
		);
	else if (number) {
		const text = numberText(pick, fields[control.id]?.unit ?? "");
		trigger = (
			<ChipFrame
				icon={Icon}
				label={control.label}
				summary={`${control.label}: ${text}`}
				valueLabel={`Change ${control.label}: ${text}`}
				value={text}
				onRemove={remove}
			/>
		);
	} else
		trigger = (
			<ChipFrame
				icon={Icon}
				label={control.label}
				summary={`${control.label} ${opWords(negative, chosen.length > 1)} ${listText(control, chosen, format)}`}
				operator={
					<OperatorMenu
						label={control.label}
						pick={pick}
						onChange={(neg) => {
							onPick(isNone(pick) ? nonePick(neg) : valuePick(neg, pick.values));
						}}
					/>
				}
				valueLabel={`Change ${control.label} values: ${listText(control, chosen, format)}`}
				value={<ValuesSummary control={control} values={chosen} />}
				onRemove={remove}
			/>
		);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			{trigger}
			<PopoverContent className="dd-fb w-64 p-0">
				{number ? (
					<NumberPicker
						control={control}
						pick={pick}
						onPick={(p) => {
							onPick(p);
							setOpen(false);
						}}
					/>
				) : (
					<ValueList
						control={control}
						chosen={chosen}
						onToggle={(v) => {
							// None stands alone: picking it replaces the values, and a value replaces it.
							if (v === null) {
								onPick(chosen.includes(null) ? undefined : nonePick(negative));
								return;
							}
							const values = chosen.filter((x) => x !== null);
							const next = values.includes(v)
								? values.filter((x) => x !== v)
								: control.multi
									? [...values, v]
									: [v];
							onPick(next.length === 0 ? undefined : valuePick(negative, next));
						}}
						onClear={remove}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- + Filter, F */

type Suggestion =
	| { kind: "value"; control: FilterControl; value: Primitive; negative: boolean }
	| { kind: "date"; control: DateControl; range: RelativeRange };

/** Reads one control's values into the menu's suggestions. One per control, so hooks stay fixed. */
function Collect({
	control,
	onValues,
}: {
	control: FilterControl;
	onValues: (id: string, values: readonly Primitive[]) => void;
}) {
	const { values } = useControlValues(control);
	useEffect(() => {
		onValues(control.id, values);
	}, [control.id, values, onValues]);
	return null;
}

/** What typed words could mean: "stat rev" → Status is Review, "last 90" → a date preset. */
function suggest(
	filters: readonly FilterControl[],
	date: DateControl | undefined,
	known: Readonly<Record<string, readonly Primitive[]>>,
	query: string,
	format: (c: Control, v: Primitive) => string,
): Suggestion[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return [];
	const out: Suggestion[] = [];
	if (date !== undefined) {
		const rest = words.filter(
			(w) => !DATE_WORDS.includes(w) && !date.label.toLowerCase().startsWith(w),
		);
		if (rest.length > 0)
			for (const r of date.presets) {
				const text = relativeLabel(r).toLowerCase();
				if (rest.every((w) => text.includes(w)))
					out.push({ kind: "date", control: date, range: r });
			}
	}
	const negative = words.includes("not");
	const rest = words.filter((w) => w !== "not" && w !== "is");
	for (const control of filters) {
		const values = known[control.id] ?? [];
		const label = control.label.toLowerCase();
		const fieldHit = rest.some((w) => label.startsWith(w));
		const valueWords = fieldHit ? rest.filter((w) => !label.startsWith(w)) : rest;
		if (valueWords.length === 0) continue;
		for (const v of values) {
			if (v === null) continue;
			const text = format(control, v).toLowerCase();
			if (valueWords.every((w) => text.includes(w)))
				out.push({ kind: "value", control, value: v, negative });
		}
	}
	return out.slice(0, 6);
}

function AddFilter({
	controls,
	picks,
	setPick,
	openDates,
	open,
	onOpenChange,
}: {
	controls: readonly Control[];
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	openDates: () => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [query, setQuery] = useState("");
	const [field, setField] = useState<Control | null>(null);
	const filters = controls.filter((c): c is FilterControl => c.kind === "filter");
	const date = controls.find((c): c is DateControl => c.kind === "date_range");
	const { fields, options } = useBar();
	const format = useFormat();
	const [known, setKnown] = useState<Record<string, readonly Primitive[]>>({});
	const onValues = useMemo(
		() => (id: string, values: readonly Primitive[]) => {
			setKnown((k) =>
				JSON.stringify(k[id]) === JSON.stringify(values) ? k : { ...k, [id]: values },
			);
		},
		[],
	);
	const textFilters = filters.filter((c) => !isNumber(c, fields));
	const suggestions = suggest(textFilters, date, known, query, format);
	const close = () => {
		onOpenChange(false);
		setField(null);
		setQuery("");
	};
	const current = (id: string) => {
		const p = picks[id];
		return typeof p === "object" && p !== null && "values" in p ? (p as ValuePick) : undefined;
	};
	const first = query.trim().toLowerCase().split(/\s+/)[0] ?? "";
	const fieldMatches = (c: Control) =>
		c.label.toLowerCase().includes(first) ||
		(c.kind === "date_range" && DATE_WORDS.some((w) => w.startsWith(first)));
	const back = (
		<button
			type="button"
			onClick={() => {
				setField(null);
			}}
			className="flex items-center gap-1.5 border-border border-b px-3 py-2 text-left text-[12px] text-muted-foreground hover:text-foreground"
		>
			<ArrowLeft className="size-3" aria-hidden /> {field?.label}
		</button>
	);
	let body: ReactNode;
	if (field === null) {
		body = (
			<Command shouldFilter={false} loop label="Add a filter">
				<CommandInput
					value={query}
					onValueChange={setQuery}
					placeholder="Filter by… try “stat rev” or “last 90”"
				/>
				<CommandList>
					<CommandEmpty>No field or value matches.</CommandEmpty>
					{suggestions.length === 0 ? null : (
						<CommandGroup heading="Suggestions">
							{suggestions.map((s) => {
								if (s.kind === "date")
									return (
										<CommandItem
											key={`date:${relativeLabel(s.range)}`}
											value={`date:${relativeLabel(s.range)}`}
											onSelect={() => {
												setPick(s.control.id, s.range);
												close();
											}}
										>
											<CalendarDays className="text-muted-foreground" aria-hidden />
											<span className="text-muted-foreground">{s.control.label}</span>
											<span className="font-medium">{relativeLabel(s.range)}</span>
										</CommandItem>
									);
								const Icon = iconOf(s.control, fields, options.icons);
								return (
									<CommandItem
										key={`${s.control.id}:${String(s.value)}`}
										value={`${s.control.id}:${String(s.value)}`}
										onSelect={() => {
											const had = current(s.control.id);
											const values =
												had !== undefined && s.control.multi && isNegative(had.op) === s.negative
													? [...new Set([...had.values, s.value])]
													: [s.value];
											setPick(s.control.id, valuePick(s.negative, values));
											close();
										}}
									>
										<Icon className="text-muted-foreground" aria-hidden />
										<span className="text-muted-foreground">{s.control.label}</span>
										<span className="text-muted-foreground">{s.negative ? "is not" : "is"}</span>
										<Mark control={s.control} value={s.value} />
										<span className="font-medium">{format(s.control, s.value)}</span>
									</CommandItem>
								);
							})}
						</CommandGroup>
					)}
					{suggestions.length === 0 ? null : <CommandSeparator />}
					<CommandGroup heading="Fields">
						{controls.filter(fieldMatches).map((c) => {
							const Icon = iconOf(c, fields, options.icons);
							const set = picks[c.id] !== undefined;
							return (
								<CommandItem
									key={c.id}
									value={c.id}
									onSelect={() => {
										setField(c);
									}}
								>
									<Icon className="text-muted-foreground" aria-hidden />
									{c.label}
									{set ? (
										<span className="ml-auto text-[11px] text-muted-foreground">set</span>
									) : null}
								</CommandItem>
							);
						})}
					</CommandGroup>
				</CommandList>
				<div
					aria-hidden
					className="flex items-center gap-3 border-border border-t px-3 py-2 text-[11px] text-muted-foreground"
				>
					<span className="inline-flex items-center gap-1">
						<Kbd>↵</Kbd> pick
					</span>
					<span className="inline-flex items-center gap-1">
						<Kbd>⇧</Kbd>
						<Kbd>F</Kbd> remove last
					</span>
					<span className="inline-flex items-center gap-1">
						<Kbd>esc</Kbd> close
					</span>
				</div>
			</Command>
		);
	} else if (field.kind === "date_range") {
		body = (
			<div className="flex flex-col">
				{back}
				<PresetList
					control={field}
					pick={picks[field.id] as DateRange | undefined}
					onPick={(r) => {
						setPick(field.id, r);
						close();
					}}
					extra={
						<button
							type="button"
							onClick={() => {
								close();
								openDates();
							}}
							className="rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
						>
							Custom range…
						</button>
					}
				/>
			</div>
		);
	} else if (field.kind === "filter" && isNumber(field, fields)) {
		body = (
			<>
				{back}
				<NumberPicker
					control={field}
					pick={current(field.id)}
					onPick={(p) => {
						setPick(field.id, p);
						close();
					}}
				/>
			</>
		);
	} else if (field.kind === "filter") {
		body = (
			<ValueList
				control={field}
				chosen={current(field.id)?.values ?? []}
				header={back}
				onBack={() => {
					setField(null);
				}}
				onToggle={(v) => {
					const had = current(field.id);
					const values = had?.values ?? [];
					const next = values.includes(v)
						? values.filter((x) => x !== v)
						: field.multi
							? [...values, v]
							: [v];
					setPick(
						field.id,
						next.length === 0 ? undefined : valuePick(had ? isNegative(had.op) : false, next),
					);
				}}
				onClear={() => {
					setPick(field.id, undefined);
				}}
			/>
		);
	}
	return (
		<Popover
			open={open}
			onOpenChange={(o) => {
				if (o) onOpenChange(true);
				else close();
			}}
		>
			<PopoverTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					aria-label="Add a filter"
					aria-keyshortcuts="F"
					className="h-7 gap-1.5 px-2 text-[13px] text-muted-foreground"
				>
					<ListFilter aria-hidden />
					Filter
					<Kbd aria-hidden>F</Kbd>
				</Button>
			</PopoverTrigger>
			<PopoverContent className="dd-fb w-72 p-0">
				{textFilters.map((c) => (
					<Collect key={c.id} control={c} onValues={onValues} />
				))}
				{body}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- the bar */

type Undo = { text: string; picks: Picks };

/** What a change did, in words, for the Undo line. */
function changeText(controls: readonly Control[], before: Picks, after: Picks): string | undefined {
	const removed = Object.keys(before).filter((id) => after[id] === undefined);
	if (removed.length === 0) return undefined;
	if (Object.keys(after).length === 0 && removed.length > 1) return "Filters cleared";
	const names = removed.map((id) => controls.find((c) => c.id === id)?.label ?? id);
	return `${names.join(", ")} filter${names.length > 1 ? "s" : ""} removed`;
}

/**
 * The dashboard's filter bar: one chip per filter, F to add one, Shift+F to remove the last,
 * Reset, Undo. Give it to the provider as `components={{ FilterBar: DashboardFilterBar }}`, or wrap
 * it to pass options.
 */
export function DashboardFilterBar({
	controls,
	picks,
	onChange,
	timezone,
	...options
}: FilterBarProps & DashboardFilterBarOptions) {
	const fields = useFilterFields(controls);
	const [adding, setAdding] = useState(false);
	// One picker open at a time, kept open while its chip turns from empty to set.
	const [openId, setOpenId] = useState<string | null>(null);
	const [undo, setUndo] = useState<Undo | null>(null);
	const order = useRef<string[]>([]);
	// A view that opened from a link says so until the viewer changes it.
	const [fromLink] = useState(() =>
		Object.keys(picks).length === 0 ? null : JSON.stringify(picks),
	);
	useEffect(() => {
		if (undo === null) return;
		const t = setTimeout(() => {
			setUndo(null);
		}, 8000);
		return () => {
			clearTimeout(t);
		};
	}, [undo]);
	const change = (next: Picks) => {
		const text = changeText(controls, picks, next);
		setUndo(text === undefined ? null : { text, picks });
		onChange(next);
	};
	const setPick = (id: string, pick: Picks[string] | undefined) => {
		const next: Picks = { ...picks };
		if (pick === undefined) delete next[id];
		else next[id] = pick;
		order.current = [...order.current.filter((x) => x !== id), ...(pick === undefined ? [] : [id])];
		change(next);
	};
	// F opens the filter menu; Shift+F removes the filter set last.
	useEffect(() => {
		const onKey = (e: globalThis.KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
			e.preventDefault();
			if (e.shiftKey) {
				const last =
					order.current.filter((id) => picks[id] !== undefined).at(-1) ?? Object.keys(picks).at(-1);
				if (last !== undefined) setPick(last, undefined);
			} else setAdding(true);
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			globalThis.removeEventListener("keydown", onKey);
		};
	});
	if (controls.length === 0) return null;
	const date = controls.find((c): c is DateControl => c.kind === "date_range");
	const filters = controls.filter((c): c is FilterControl => c.kind === "filter");
	const datePick = date === undefined ? undefined : (picks[date.id] as DateRange | undefined);
	const pickOf = (id: string) => picks[id] as ValuePick | undefined;
	const any = Object.keys(picks).length > 0;
	const linked = fromLink !== null && JSON.stringify(picks) === fromLink;
	const openProps = (id: string) => ({
		open: openId === id,
		setOpen: (o: boolean) => {
			setOpenId(o ? id : null);
		},
	});
	const bar = { fields, options, timezone };
	return (
		<Ctx.Provider value={bar}>
			<div className="dd-fb pb-1">
				<div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Filters">
					{date === undefined ? null : (
						<DateChip
							control={date}
							pick={datePick}
							{...openProps(date.id)}
							onPick={(r) => {
								setPick(date.id, r);
							}}
						/>
					)}
					{filters.slice(0, -1).map((c) => (
						<FilterChip
							key={c.id}
							control={c}
							pick={pickOf(c.id)}
							{...openProps(c.id)}
							onPick={(p) => {
								setPick(c.id, p);
							}}
						/>
					))}
					{/* The last chip and Filter wrap together, so Filter never sits alone on a row. */}
					<span className="inline-flex items-center gap-1.5">
						{filters.slice(-1).map((c) => (
							<FilterChip
								key={c.id}
								control={c}
								pick={pickOf(c.id)}
								{...openProps(c.id)}
								onPick={(p) => {
									setPick(c.id, p);
								}}
							/>
						))}
						<AddFilter
							controls={controls}
							picks={picks}
							setPick={setPick}
							openDates={() => {
								if (date !== undefined) setOpenId(date.id);
							}}
							open={adding}
							onOpenChange={setAdding}
						/>
					</span>
					{any ? (
						<div className="ml-auto flex items-center gap-1">
							<span className="text-[12px] text-muted-foreground">
								{linked ? "From a link" : "Your view"}
							</span>
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									order.current = [];
									change({});
								}}
							>
								<RotateCcw aria-hidden />
								Reset
							</Button>
						</div>
					) : null}
				</div>
				<div
					role="status"
					aria-live="polite"
					className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2"
				>
					{undo === null ? null : (
						<div className="pointer-events-auto inline-flex animate-in items-center gap-3 rounded-md bg-foreground px-3 py-1.5 text-[13px] text-background shadow-lg">
							{undo.text}
							<button
								type="button"
								className="font-semibold underline-offset-2 hover:underline"
								onClick={() => {
									onChange(undo.picks);
									setUndo(null);
								}}
							>
								Undo
							</button>
						</div>
					)}
				</div>
			</div>
		</Ctx.Provider>
	);
}
