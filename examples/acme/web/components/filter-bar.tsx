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
import {
	type Control,
	type DateRange,
	isDateRange,
	isValuePick,
	type Picks,
	type Primitive,
} from "derive-dashboards/core";
import {
	type FilterBarProps,
	filterRules,
	useControlValues,
	useFilterFields,
	useSaysDates,
} from "derive-dashboards/react";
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

// The bar's rules (picks, dates, numbers, the menu's suggestions) come from the package, so this
// bar behaves exactly like the built-in one; what is here is how it looks.
type FilterControl = filterRules.FilterControl;
type DateControl = filterRules.DateControl;
type ValuePick = filterRules.ValuePick;
type Fields = filterRules.Fields;
const {
	addDays,
	canFlip,
	takesMany,
	changeText,
	chosenOf,
	daysLabel,
	daysPick,
	defaultFormat,
	isNegative,
	isNumber,
	listText,
	matchingFields,
	numberBounds,
	numberDraft,
	numberPresets,
	numberSides,
	numberText,
	offersNone,
	opWord,
	pickedDays,
	rangeLabel,
	relativeLabel,
	suggest,
	suggestionPick,
	toggled,
	flipped,
} = filterRules;
/** The date range picked for a control, when one is. */
const rangeAt = (picks: Picks, id: string): DateRange | undefined => {
	const p = picks[id];
	return p !== undefined && isDateRange(p) ? p : undefined;
};
const OP_TEXT = { isWord: "is", isNotWord: "is not", isAnyOf: "is any of", isNoneOf: "is none of" };
const opWords = (negative: boolean, many: boolean) => OP_TEXT[opWord(negative, many)];
const PROBLEM_TEXT = {
	notNumbers: "Enter numbers only.",
	minOverMax: "The minimum must be no more than the maximum.",
	oneBound: "Enter a minimum or a maximum, not both.",
	bothBounds: "Enter both a minimum and a maximum.",
};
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
	/**
	 * Lets the calendar pick days after today, for a dashboard of what is planned (renewals,
	 * bookings). Left out, days to come are off, as on the built-in bar; `<Dashboard
	 * filterBar={{ futureDays: true }}>` reaches this bar too.
	 */
	futureDays?: boolean;
};

/** Today in the dashboard's time zone (the viewer's when it names none), as a day of the calendar. */
function todayIn(zone: string | undefined): Date {
	try {
		const parts = new Intl.DateTimeFormat("en-CA", {
			timeZone: zone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(new Date());
		const [year = 1970, month = 1, day = 1] = parts.split("-").map(Number);
		// Noon, so no zone moves it to the day before or after.
		return new Date(year, month - 1, day, 12);
	} catch {
		return new Date();
	}
}

/* ---------------------------------------------------------------- what the model says */

const Ctx = createContext<{
	fields: Fields;
	options: DashboardFilterBarOptions;
	timezone?: string | undefined;
}>({
	fields: {},
	options: {},
});
const useBar = () => useContext(Ctx);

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

function useFormat() {
	const { options } = useBar();
	const own = options.formatValue;
	return own === undefined
		? defaultFormat
		: (control: Control, v: Primitive) => own(control, v) ?? defaultFormat(control, v);
}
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
	icon: Icon;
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
			<PopoverTrigger
				type="button"
				aria-label={`${label} filter`}
				className={cn(SEGMENT, "text-muted-foreground")}
			>
				<Icon className="size-3.5" aria-hidden />
				<span className="font-medium text-foreground">{label}</span>
			</PopoverTrigger>
			{operator}
			<PopoverTrigger
				type="button"
				aria-label={valueLabel}
				className={cn(SEGMENT, "border-border border-l font-medium")}
			>
				{value}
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
			<PopoverTrigger
				type="button"
				aria-label={`${label} operator: ${now}. Change`}
				className={cn(
					SEGMENT,
					"gap-0.5 border-border border-l text-muted-foreground hover:text-foreground",
				)}
			>
				{now}
				<ChevronDown className="size-3 opacity-60" aria-hidden />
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
 * A searchable listbox of a control's values. Its options say whether each value is chosen
 * (`aria-selected`), the active row is separate (`aria-activedescendant`) and kept in view, the
 * order stays put while it is open, and results that no longer match what is typed are never
 * offered. A control's own list is searched by what it shows; a lookup on the server.
 */
function ValueList({
	control,
	chosen,
	multiselect,
	onToggle,
	onClear,
	onBack,
	header,
}: {
	control: FilterControl;
	chosen: readonly Primitive[];
	/** Whether the control takes several values at once (else picking one replaces it). */
	multiselect: boolean;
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
	const own = typeof control.values === "object";
	const read = useControlValues(control, { search: own ? "" : debounced, limit: 50 });
	const { values, loading } = read;
	// The values chosen when the list opened stay on top; later choices stay where they are.
	const [pinned] = useState(() => chosen);
	const needle = search.trim().toLowerCase();
	const shown = useMemo(() => {
		const none = offersNone(control);
		const matches = (v: Primitive) =>
			(v !== null || none) &&
			(format(control, v).toLowerCase().includes(needle) ||
				(!own && String(v).toLowerCase().includes(needle)));
		const rest = values.filter((v) => !pinned.includes(v));
		const tail = none && !pinned.includes(null) && !rest.includes(null) ? [null] : [];
		return [...pinned, ...rest, ...tail].filter((v) => matches(v));
	}, [values, pinned, needle, format, control, own]);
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
		if (e.nativeEvent.isComposing) return;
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
				aria-multiselectable={multiselect}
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
								ref={(el) => {
									if (i === active) el?.scrollIntoView?.({ block: "nearest" });
								}}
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
										"flex size-3.5 items-center justify-center border",
										multiselect ? "rounded-[4px]" : "rounded-full",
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
			{read.failed ? (
				<div
					role="alert"
					className="flex items-center justify-between border-border border-t px-3 py-2 text-[12px] text-destructive"
				>
					Could not load the values.
					<button type="button" className="underline" onClick={read.retry}>
						Retry
					</button>
				</div>
			) : null}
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
	onPick: (r?: DateRange) => void;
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
					onPick();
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
	onPick: (r?: DateRange) => void;
}) {
	const narrow = useNarrow();
	const { timezone, options } = useBar();
	const zone = timezone === undefined ? "the dashboard's time zone" : timezone.replaceAll("_", " ");
	// Today is the dashboard's own, in the zone its days are read in, as the built-in bar reads it.
	const today = todayIn(timezone);
	const zoneLine = `Days in ${zone}`;
	const [initial] = useState(() => pickedDays(pick));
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
					defaultMonth={initial?.from ?? addDays(today, narrow ? 0 : -30)}
					{...(options.futureDays === true ? {} : { disabled: { after: today } })}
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
							onPick(daysPick(days.from, days.to));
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
	onPick: (p?: ValuePick) => void;
}) {
	const field = useBar().fields[control.id];
	const spec = {
		unit: field?.unit ?? "",
		noun: control.label.toLowerCase(),
		edges: field?.buckets ?? [],
	};
	const quick = numberPresets(spec.edges, spec.unit, control.ops);
	const [bounds] = useState(() => numberBounds(pick));
	const [min, setMin] = useState(bounds.min);
	const [max, setMax] = useState(bounds.max);
	const draft = numberDraft(min, max, control.ops, pick?.op);
	const sides = numberSides(control.ops, pick?.op);
	const problem = draft.problem === undefined ? undefined : PROBLEM_TEXT[draft.problem];
	const errorId = useId();
	const apply = () => {
		if (problem === undefined) onPick(draft.pick);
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
				{sides.min || sides.exact ? (
					<input
						className={input}
						inputMode="decimal"
						aria-label={`${sides.exact ? "Value" : "Minimum"} ${spec.noun}`}
						aria-invalid={problem !== undefined}
						aria-describedby={problem === undefined ? undefined : errorId}
						placeholder={sides.exact ? "Value" : "Min"}
						value={min}
						onChange={(e) => {
							setMin(e.target.value);
						}}
						onKeyDown={(e) => {
							if (e.key === "Enter") apply();
						}}
					/>
				) : null}
				{sides.min && sides.max ? <span>to</span> : null}
				{sides.max ? (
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
				) : null}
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

/* ---------------------------------------------------------------- one control as a chip */

type OpenProps = { open: boolean; setOpen: (open: boolean) => void };

/**
 * What the date chip says of the dashboard's dates (`span`): in place of a pick when there is
 * none, and beside one that names no dates itself ("Last 30 days"). While the tiles' answers
 * are on their way (`null`) it says so where the dates will be: a mark to the eye, a word to
 * the ear.
 */
function datesSaid(pick: DateRange | undefined, span: string | null | undefined) {
	const seen = span === null ? "…" : span;
	const heard = span === null ? "loading dates" : span;
	// To the ear the dates shown are said as shown, not as a pick, which reads the same.
	const shown = typeof span === "string" ? `showing ${span}` : heard;
	if (pick === undefined)
		return { text: seen ?? NO_DATES, beside: undefined, spoken: shown ?? NO_DATES };
	const text = rangeLabel(pick);
	if (!("last" in pick) || seen === undefined) return { text, beside: undefined, spoken: text };
	return { text, beside: seen, spoken: `${text}, ${heard ?? ""}` };
}

function DateChip({
	control,
	pick,
	span,
	onPick,
	open,
	setOpen,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	span: string | null | undefined;
	onPick: (r?: DateRange) => void;
} & OpenProps) {
	const { text, beside, spoken } = datesSaid(pick, span);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<ChipFrame
				icon={CalendarDays}
				label={control.label}
				summary={`${control.label}: ${spoken}`}
				valueLabel={`Change ${control.label} dates: ${spoken}`}
				value={
					<>
						<span className={pick === undefined ? "font-normal text-muted-foreground" : ""}>
							{text}
						</span>
						{beside === undefined ? null : (
							<span className="font-normal text-muted-foreground">{beside}</span>
						)}
						<ChevronDown className="size-3 text-muted-foreground" aria-hidden />
					</>
				}
				{...(pick === undefined
					? {}
					: {
							onRemove: () => {
								onPick();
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
	onPick: (p?: ValuePick) => void;
} & OpenProps) {
	const { fields, options } = useBar();
	const format = useFormat();
	const Icon = iconOf(control, fields, options.icons);
	const number = isNumber(control, fields);
	const negative = pick !== undefined && isNegative(pick.op);
	const chosen = chosenOf(pick);
	const remove = () => {
		onPick();
	};
	let trigger: ReactNode;
	if (pick === undefined)
		trigger = (
			<PopoverTrigger
				type="button"
				aria-label={`Filter by ${control.label}`}
				// On a phone the unset pinned filters live in the Filter menu, so the bar stays short.
				className="hidden h-7 items-center gap-1.5 rounded-md border border-border border-dashed px-2 text-[13px] text-foreground/70 outline-none hover:border-solid hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:inline-flex"
			>
				<Icon className="size-3.5" aria-hidden />
				{control.label}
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
					// Only where the control can say "is not"; else the operator is plain text.
					canFlip(control, pick) ? (
						<OperatorMenu
							label={control.label}
							pick={pick}
							onChange={(neg) => {
								onPick(flipped(control, pick, neg));
							}}
						/>
					) : (
						<span className="px-2 text-muted-foreground">
							{opWords(negative, chosen.length > 1)}
						</span>
					)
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
						multiselect={takesMany(control, negative)}
						onToggle={(v) => {
							// None stands alone: picking it replaces the values, and a value replaces it.
							onPick(toggled(control, pick, v));
						}}
						onClear={remove}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- + Filter, F */

/** The longest typed word that is not the field's name, "is" or "not": what to ask a lookup for. */
function lookupTerm(control: FilterControl, query: string): string {
	if (typeof control.values === "object") return "";
	const label = control.label.toLowerCase().split(/\s+/u);
	return query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((w) => w !== "" && w !== "is" && w !== "not" && !label.some((p) => p.startsWith(w)))
		.reduce((a, w) => (w.length > a.length ? w : a), "");
}

/** Reads one control's values into the menu's suggestions. One per control, so hooks stay fixed. */
function Collect({
	control,
	query,
	onValues,
}: {
	control: FilterControl;
	query: string;
	onValues: (id: string, values: readonly Primitive[], retry: (() => void) | null) => void;
}) {
	const { values, failed, retry } = useControlValues(control, {
		search: lookupTerm(control, query),
	});
	useEffect(() => {
		onValues(control.id, values, failed ? retry : null);
	}, [control.id, values, failed, retry, onValues]);
	return null;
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
	// Fields whose values could not be read, with how to ask again: said in the menu with Retry.
	const [failed, setFailed] = useState<Record<string, () => void>>({});
	const onValues = useMemo(
		() => (id: string, values: readonly Primitive[], retry: (() => void) | null) => {
			setKnown((k) =>
				JSON.stringify(k[id]) === JSON.stringify(values) ? k : { ...k, [id]: values },
			);
			setFailed((f) => {
				if ((f[id] === undefined) === (retry === null)) return f;
				const { [id]: _, ...rest } = f;
				return retry === null ? rest : { ...rest, [id]: retry };
			});
		},
		[],
	);
	// Lookups are asked once typing settles, not on every key.
	const [settled, setSettled] = useState(query);
	useEffect(() => {
		const t = setTimeout(() => {
			setSettled(query);
		}, 150);
		return () => {
			clearTimeout(t);
		};
	}, [query]);
	const textFilters = filters.filter((c) => !isNumber(c, fields));
	const suggestions = suggest({ filters: textFilters, date, known, query, format });
	const close = () => {
		onOpenChange(false);
		setField(null);
		setQuery("");
	};
	const current = (id: string) => {
		const p = picks[id];
		return typeof p === "object" && p !== null && "values" in p ? p : undefined;
	};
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
				{Object.keys(failed).length === 0 ? null : (
					<div
						role="alert"
						className="flex items-center justify-between border-border border-b px-3 py-2 text-[12px] text-destructive"
					>
						Some values could not be loaded.
						<button
							type="button"
							className="underline"
							onClick={() => {
								for (const retry of Object.values(failed)) retry();
							}}
						>
							Retry
						</button>
					</div>
				)}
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
											setPick(s.control.id, suggestionPick(s, picks));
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
						{matchingFields(controls, query).map((c) => {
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
					pick={rangeAt(picks, field.id)}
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
				chosen={chosenOf(current(field.id))}
				multiselect={takesMany(
					field,
					current(field.id) !== undefined && isNegative(current(field.id)?.op ?? "equals"),
				)}
				header={back}
				onBack={() => {
					setField(null);
				}}
				onToggle={(v) => {
					setPick(field.id, toggled(field, current(field.id), v));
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
			<PopoverTrigger
				type="button"
				aria-label="Add a filter"
				aria-keyshortcuts="F"
				className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-4"
			>
				<ListFilter aria-hidden />
				Filter
				<Kbd aria-hidden>F</Kbd>
			</PopoverTrigger>
			<PopoverContent className="dd-fb w-72 p-0">
				{textFilters.map((c) => (
					<Collect key={c.id} control={c} query={settled} onValues={onValues} />
				))}
				{body}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- the bar */

type Undo = { text: string; picks: Picks };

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
	span,
	...options
}: FilterBarProps & DashboardFilterBarOptions) {
	// Its date chip says the dashboard's dates (`span`), so the dashboard leaves them out under
	// its tabs.
	useSaysDates();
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
			const target = e.target instanceof HTMLElement ? e.target : null;
			if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
			e.preventDefault();
			if (e.shiftKey) {
				const last =
					order.current.findLast((id) => picks[id] !== undefined) ?? Object.keys(picks).at(-1);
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
	const datePick = date === undefined ? undefined : rangeAt(picks, date.id);
	const pickOf = (id: string) => {
		const p = picks[id];
		return isValuePick(p) ? p : undefined;
	};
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
							span={span}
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
