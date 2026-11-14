// A Linear-style filter bar for Derive Dashboards, built from shadcn/ui primitives (Radix
// Popover, cmdk, react-day-picker). It takes the same props as the built-in bar, so a host
// passes it to <DashboardsProvider filterBar={…}>. The anatomy follows bazza/ui's Linear-inspired
// filter: one chip per filter, split into field, operator, values and remove.
import type { Control, DateRange, Op, Picks, Primitive } from "derive-dashboards/core";
import { type FilterBarProps, useControlValues } from "derive-dashboards/react";
import {
	ArrowLeft,
	CalendarDays,
	Check,
	ChevronDown,
	CircleDashed,
	Clock3,
	Link2,
	ListFilter,
	type LucideIcon,
	RotateCcw,
	SignalHigh,
	UserRound,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { DateRange as DayRange } from "react-day-picker";
import {
	Button,
	Calendar,
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	cn,
	Kbd,
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "../ui/primitives";

type FilterControl = Extract<Control, { kind: "filter" }>;
type DateControl = Extract<Control, { kind: "date_range" }>;
type ValuePick = { op: Op; values: readonly Primitive[] };

/* ---------------------------------------------------------------- Acme's own decoration */

const ICONS: Record<string, LucideIcon> = {
	range: CalendarDays,
	status: CircleDashed,
	priority: SignalHigh,
	assignee: UserRound,
	hours: Clock3,
};
const TONES: Record<string, Record<string, string>> = {
	status: { todo: "#a1a1aa", doing: "#3b82f6", review: "#f59e0b", done: "#16a34a" },
	priority: { low: "#a1a1aa", medium: "#3b82f6", high: "#f59e0b", urgent: "#dc2626" },
};
/** Number controls: their quick picks, from the model's buckets (2 and 8 hours). */
const NUMBER_CONTROLS: Record<string, { unit: string; edges: readonly number[] }> = {
	hours: { unit: "h", edges: [2, 8] },
};

/* ---------------------------------------------------------------- words */

const title = (v: Primitive) => {
	const s = String(v);
	return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
};
const initials = (name: string) =>
	name
		.split(/\s+/)
		.slice(0, 2)
		.map((w) => w[0] ?? "")
		.join("")
		.toUpperCase();
const NEGATIVE = new Set<Op>(["notEquals", "notIn"]);
const isNegative = (op: Op) => NEGATIVE.has(op);
const opWord = (pick: ValuePick) =>
	isNegative(pick.op)
		? pick.values.length > 1
			? "is none of"
			: "is not"
		: pick.values.length > 1
			? "is any of"
			: "is";

function valuePick(negative: boolean, values: readonly Primitive[]): ValuePick {
	if (negative) return { op: values.length > 1 ? "notIn" : "notEquals", values };
	return { op: values.length > 1 ? "in" : "equals", values };
}

const DAY_MS = 86_400_000;
const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const fmtYear = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	year: "numeric",
});

function relativeLabel(r: { last: number; unit: string }): string {
	if (r.last === 1 && r.unit !== "day") return `This ${r.unit}`;
	return `Last ${String(r.last)} ${r.unit}s`;
}
function resolve(r: DateRange): { from: Date; to: Date } {
	if ("from" in r)
		return { from: new Date(r.from), to: new Date(new Date(r.to).getTime() - DAY_MS) };
	const now = new Date();
	const to = now;
	const from = new Date(now);
	if (r.unit === "day") from.setDate(now.getDate() - r.last + 1);
	else if (r.unit === "week") from.setDate(now.getDate() - 7 * r.last + 1);
	else if (r.unit === "month") from.setMonth(now.getMonth() - r.last + 1, 1);
	else if (r.unit === "quarter")
		from.setMonth(Math.floor(now.getMonth() / 3) * 3 - 3 * (r.last - 1), 1);
	else if (r.unit === "year") from.setFullYear(now.getFullYear() - r.last + 1, 0, 1);
	return { from, to };
}
const spanText = (r: DateRange) => {
	const { from, to } = resolve(r);
	return `${fmt.format(from)} – ${fmtYear.format(to)}`;
};
const rangeLabel = (r: DateRange) => ("from" in r ? spanText(r) : relativeLabel(r));
const midnight = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

/* ---------------------------------------------------------------- the chip */

/** One filter: field, operator, values and remove, each its own target. */
function Chip({
	icon: Icon,
	label,
	op,
	onOp,
	value,
	onRemove,
	children,
	open,
	onOpenChange,
	wide,
}: {
	icon: LucideIcon;
	label: string;
	op?: string;
	onOp?: () => void;
	value: ReactNode;
	onRemove?: () => void;
	children: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	wide?: boolean;
}) {
	return (
		<div className="group inline-flex h-7 items-stretch overflow-hidden rounded-md border border-border bg-background text-[13px] shadow-xs">
			<Popover open={open} onOpenChange={onOpenChange}>
				<PopoverTrigger asChild>
					<button
						type="button"
						className="inline-flex items-center gap-1.5 px-2 text-muted-foreground outline-none hover:bg-accent focus-visible:bg-accent"
					>
						<Icon className="size-3.5" />
						<span className="font-medium text-foreground">{label}</span>
					</button>
				</PopoverTrigger>
				{op === undefined ? null : (
					<button
						type="button"
						onClick={onOp}
						title="Switch between is and is not"
						className="border-border border-l px-2 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
					>
						{op}
					</button>
				)}
				<PopoverTrigger asChild>
					<button
						type="button"
						className="inline-flex items-center gap-1.5 border-border border-l px-2 font-medium outline-none hover:bg-accent focus-visible:bg-accent"
					>
						{value}
					</button>
				</PopoverTrigger>
				<PopoverContent className={cn("p-0", wide ? "w-auto" : "w-64")}>{children}</PopoverContent>
			</Popover>
			{onRemove === undefined ? null : (
				<button
					type="button"
					aria-label={`Remove ${label} filter`}
					onClick={onRemove}
					className="border-border border-l px-1.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
				>
					<X className="size-3.5" />
				</button>
			)}
		</div>
	);
}

/** What a value looks like in a list and on a chip: a tone dot or a person's initials. */
function Mark({ control, value }: { control: Control; value: Primitive }) {
	const tone = TONES[control.id]?.[String(value)];
	if (tone !== undefined)
		return <span className="size-2 shrink-0 rounded-full" style={{ background: tone }} />;
	if (control.id === "assignee")
		return (
			<span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-[8px] text-brand">
				{initials(String(value))}
			</span>
		);
	return null;
}

function ValuesSummary({ control, values }: { control: Control; values: readonly Primitive[] }) {
	const [first] = values;
	if (first === undefined) return null;
	return (
		<>
			<span className="flex -space-x-0.5">
				{values.slice(0, 3).map((v) => (
					<Mark key={String(v)} control={control} value={v} />
				))}
			</span>
			<span>{title(first)}</span>
			{values.length > 1 ? (
				<span className="text-muted-foreground">+{String(values.length - 1)}</span>
			) : null}
		</>
	);
}

/* ---------------------------------------------------------------- pickers */

/** A searchable checklist of a control's values; lookup lists search on the server. */
function ValueList({
	control,
	chosen,
	onToggle,
	onClear,
	autoFocus,
	header,
}: {
	control: FilterControl;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
	onClear: () => void;
	autoFocus?: boolean;
	header?: ReactNode;
}) {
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
	const shown = useMemo(() => {
		const rest = values.filter((v) => !chosen.includes(v));
		const picked = chosen.filter((v) => String(v).toLowerCase().includes(search.toLowerCase()));
		return [...picked, ...rest];
	}, [values, chosen, search]);
	return (
		<Command shouldFilter={false} loop>
			{header}
			<CommandInput
				autoFocus={autoFocus}
				value={search}
				onValueChange={setSearch}
				placeholder={`Search ${control.label.toLowerCase()}…`}
			/>
			<CommandList>
				<CommandEmpty>{loading ? "Looking…" : "No matches."}</CommandEmpty>
				<CommandGroup>
					{shown.map((v) => {
						const on = chosen.includes(v);
						return (
							<CommandItem
								key={String(v)}
								value={String(v)}
								onSelect={() => {
									onToggle(v);
								}}
							>
								<span
									className={cn(
										"flex size-3.5 items-center justify-center rounded-[4px] border",
										on ? "border-primary bg-primary text-primary-foreground" : "border-input",
									)}
								>
									{on ? <Check className="size-2.5" strokeWidth={3} /> : null}
								</span>
								<Mark control={control} value={v} />
								<span className="truncate">{title(v)}</span>
							</CommandItem>
						);
					})}
				</CommandGroup>
			</CommandList>
			<div className="flex items-center justify-between border-border border-t px-3 py-2 text-[12px] text-muted-foreground">
				<span>{chosen.length === 0 ? "Any value" : `${String(chosen.length)} selected`}</span>
				{chosen.length === 0 ? null : (
					<button type="button" className="hover:text-foreground" onClick={onClear}>
						Clear
					</button>
				)}
			</div>
		</Command>
	);
}

/** Presets on the left, a two-month calendar on the right, the resolved dates below. */
function DatePicker({
	control,
	pick,
	onPick,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
}) {
	const initial = pick === undefined ? undefined : resolve(pick);
	const [days, setDays] = useState<DayRange | undefined>(initial);
	const custom = days?.from !== undefined && days.to !== undefined;
	return (
		<div className="flex flex-col sm:flex-row">
			<div className="flex flex-col gap-0.5 border-border p-1.5 sm:w-40 sm:border-r">
				{control.presets.map((p) => {
					const on =
						pick !== undefined && !("from" in pick) && JSON.stringify(pick) === JSON.stringify(p);
					return (
						<button
							key={relativeLabel(p)}
							type="button"
							onClick={() => {
								onPick(p);
							}}
							className={cn(
								"flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent",
								on && "bg-accent font-medium",
							)}
						>
							{relativeLabel(p)}
							{on ? <Check className="size-3.5" /> : null}
						</button>
					);
				})}
				<div className="my-1 h-px bg-border" />
				<button
					type="button"
					onClick={() => {
						onPick(undefined);
					}}
					className="rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground hover:bg-accent"
				>
					Any time
				</button>
			</div>
			<div className="flex flex-col">
				<Calendar
					mode="range"
					numberOfMonths={2}
					selected={days}
					onSelect={setDays}
					defaultMonth={new Date(Date.now() - 30 * DAY_MS)}
					disabled={{ after: new Date() }}
				/>
				<div className="flex items-center justify-between gap-3 border-border border-t px-3 py-2 text-[12px] text-muted-foreground">
					<span>
						{custom && days.from && days.to
							? `${fmt.format(days.from)} – ${fmtYear.format(days.to)}`
							: pick === undefined
								? "Pick a start and an end"
								: spanText(pick)}
					</span>
					<Button
						size="xs"
						disabled={!custom}
						onClick={() => {
							if (days?.from === undefined || days.to === undefined) return;
							onPick({
								from: midnight(days.from).toISOString(),
								to: new Date(midnight(days.to).getTime() + DAY_MS).toISOString(),
							} as DateRange);
						}}
					>
						Apply range
					</Button>
				</div>
			</div>
		</div>
	);
}

/** A number range: quick picks from the model's buckets, or your own bounds. */
function NumberPicker({
	control,
	pick,
	onPick,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
}) {
	const spec = NUMBER_CONTROLS[control.id] ?? { unit: "", edges: [] };
	const [lo, hi] = spec.edges;
	const quick: { label: string; pick: ValuePick }[] =
		lo === undefined || hi === undefined
			? []
			: [
					{ label: `Under ${String(lo)} ${spec.unit}`, pick: { op: "lt", values: [lo] } },
					{
						label: `${String(lo)} to ${String(hi)} ${spec.unit}`,
						pick: { op: "between", values: [lo, hi] },
					},
					{ label: `${String(hi)} ${spec.unit} or more`, pick: { op: "gte", values: [hi] } },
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
	const apply = () => {
		const a = min === "" ? undefined : Number(min);
		const b = max === "" ? undefined : Number(max);
		if (a !== undefined && b !== undefined) onPick({ op: "between", values: [a, b] });
		else if (a !== undefined) onPick({ op: "gte", values: [a] });
		else if (b !== undefined) onPick({ op: "lt", values: [b] });
		else onPick(undefined);
	};
	const input =
		"h-8 w-full rounded-md border border-input bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
	return (
		<div className="flex flex-col gap-2 p-2">
			<div className="flex flex-col gap-0.5">
				{quick.map((q) => {
					const on = JSON.stringify(q.pick) === JSON.stringify(pick);
					return (
						<button
							key={q.label}
							type="button"
							onClick={() => {
								onPick(q.pick);
							}}
							className={cn(
								"flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent",
								on && "bg-accent font-medium",
							)}
						>
							{q.label}
							{on ? <Check className="size-3.5" /> : null}
						</button>
					);
				})}
			</div>
			<div className="h-px bg-border" />
			<div className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground">
				<input
					className={input}
					inputMode="decimal"
					placeholder="Min"
					value={min}
					onChange={(e) => {
						setMin(e.target.value);
					}}
				/>
				<span>to</span>
				<input
					className={input}
					inputMode="decimal"
					placeholder="Max"
					value={max}
					onChange={(e) => {
						setMax(e.target.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") apply();
					}}
				/>
			</div>
			<Button size="xs" onClick={apply}>
				Apply
			</Button>
		</div>
	);
}

function numberText(control: FilterControl, pick: ValuePick): string {
	const unit = NUMBER_CONTROLS[control.id]?.unit ?? "";
	const [a, b] = pick.values;
	if (pick.op === "between") return `${String(a)}–${String(b)} ${unit}`;
	if (pick.op === "gte") return `≥ ${String(a)} ${unit}`;
	return `< ${String(a)} ${unit}`;
}

/* ---------------------------------------------------------------- one control as a chip */

function DateChip({
	control,
	pick,
	onPick,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Chip
			icon={CalendarDays}
			label={control.label}
			open={open}
			onOpenChange={setOpen}
			wide
			value={
				<>
					<span className={pick === undefined ? "font-normal text-muted-foreground" : ""}>
						{pick === undefined ? "Any time" : rangeLabel(pick)}
					</span>
					<ChevronDown className="size-3 text-muted-foreground" />
				</>
			}
			{...(pick === undefined
				? {}
				: {
						onRemove: () => {
							onPick(undefined);
						},
					})}
		>
			<DatePicker
				control={control}
				pick={pick}
				onPick={(r) => {
					onPick(r);
					setOpen(false);
				}}
			/>
		</Chip>
	);
}

function FilterChip({
	control,
	pick,
	onPick,
	open,
	setOpen,
}: {
	control: FilterControl;
	pick: ValuePick;
	onPick: (p: ValuePick | undefined) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const Icon = ICONS[control.id] ?? ListFilter;
	if (NUMBER_CONTROLS[control.id] !== undefined)
		return (
			<Chip
				icon={Icon}
				label={control.label}
				open={open}
				onOpenChange={setOpen}
				value={numberText(control, pick)}
				onRemove={() => {
					onPick(undefined);
				}}
			>
				<NumberPicker
					control={control}
					pick={pick}
					onPick={(p) => {
						onPick(p);
						setOpen(false);
					}}
				/>
			</Chip>
		);
	const negative = isNegative(pick.op);
	return (
		<Chip
			icon={Icon}
			label={control.label}
			op={opWord(pick)}
			onOp={() => {
				onPick(valuePick(!negative, pick.values));
			}}
			open={open}
			onOpenChange={setOpen}
			value={<ValuesSummary control={control} values={pick.values} />}
			onRemove={() => {
				onPick(undefined);
			}}
		>
			<ValueList
				autoFocus
				control={control}
				chosen={pick.values}
				onToggle={(v) => {
					const next = pick.values.includes(v)
						? pick.values.filter((x) => x !== v)
						: control.multi
							? [...pick.values, v]
							: [v];
					onPick(next.length === 0 ? undefined : valuePick(negative, next));
				}}
				onClear={() => {
					onPick(undefined);
				}}
			/>
		</Chip>
	);
}

/** A pinned filter with nothing set: one quiet button that opens its picker. */
function EmptyChip({
	control,
	onPick,
	open,
	setOpen,
}: {
	control: FilterControl;
	onPick: (p: ValuePick | undefined) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const Icon = ICONS[control.id] ?? ListFilter;
	const number = NUMBER_CONTROLS[control.id] !== undefined;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border border-dashed px-2 text-[13px] text-muted-foreground outline-none hover:border-solid hover:bg-accent hover:text-foreground focus-visible:bg-accent"
				>
					<Icon className="size-3.5" />
					{control.label}
				</button>
			</PopoverTrigger>
			<PopoverContent className="w-64 p-0">
				{number ? (
					<NumberPicker
						control={control}
						pick={undefined}
						onPick={(p) => {
							onPick(p);
							setOpen(false);
						}}
					/>
				) : (
					<ValueList
						autoFocus
						control={control}
						chosen={[]}
						onToggle={(v) => {
							onPick(valuePick(false, [v]));
						}}
						onClear={() => {}}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- + Filter, F */

/** Every value a typed word could mean, for "stat rev" → Status is Review. */
function useSuggestions(controls: readonly FilterControl[], query: string) {
	const status = controls.find((c) => c.id === "status");
	const assignee = controls.find((c) => c.id === "assignee");
	const priority = controls.find((c) => c.id === "priority");
	const known: Record<string, readonly Primitive[]> = {
		status: useControlValues(status ?? FALLBACK).values,
		assignee: useControlValues(assignee ?? FALLBACK).values,
		priority: priority?.values === "lookup" ? [] : (priority?.values ?? []),
	};
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return [];
	const out: { control: FilterControl; value: Primitive; negative: boolean }[] = [];
	const negative = words.includes("not");
	const rest = words.filter((w) => w !== "not" && w !== "is");
	for (const control of controls) {
		const values = known[control.id] ?? [];
		const label = control.label.toLowerCase();
		const fieldHit = rest.some((w) => label.startsWith(w));
		const valueWords = fieldHit ? rest.filter((w) => !label.startsWith(w)) : rest;
		if (valueWords.length === 0) continue;
		for (const v of values) {
			const text = String(v).toLowerCase();
			if (valueWords.every((w) => text.includes(w))) out.push({ control, value: v, negative });
		}
	}
	return out.slice(0, 6);
}
const FALLBACK: FilterControl = {
	id: "__none",
	label: "",
	kind: "filter",
	member: "",
	ops: [],
	values: [],
	multi: false,
};

function AddFilter({
	controls,
	picks,
	setPick,
	open,
	onOpenChange,
}: {
	controls: readonly Control[];
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [query, setQuery] = useState("");
	const [field, setField] = useState<FilterControl | null>(null);
	const filters = controls.filter((c): c is FilterControl => c.kind === "filter");
	const suggestions = useSuggestions(filters, query);
	const close = () => {
		onOpenChange(false);
		setField(null);
		setQuery("");
	};
	const current = (id: string) => {
		const p = picks[id];
		return typeof p === "object" && p !== null && "values" in p ? (p as ValuePick) : undefined;
	};
	return (
		<Popover
			open={open}
			onOpenChange={(o) => {
				if (o) onOpenChange(true);
				else close();
			}}
		>
			<PopoverTrigger asChild>
				<Button variant="ghost" size="xs" className="text-muted-foreground">
					<ListFilter />
					Filter
					<Kbd>F</Kbd>
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-72 p-0">
				{field === null ? (
					<Command shouldFilter={false} loop>
						<CommandInput
							autoFocus
							value={query}
							onValueChange={setQuery}
							placeholder="Filter by… try “stat rev”"
						/>
						<CommandList>
							<CommandEmpty>No field or value matches.</CommandEmpty>
							{suggestions.length === 0 ? null : (
								<CommandGroup heading="Suggestions">
									{suggestions.map((s) => (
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
											{(() => {
												const Icon = ICONS[s.control.id] ?? ListFilter;
												return <Icon className="text-muted-foreground" />;
											})()}
											<span className="text-muted-foreground">{s.control.label}</span>
											<span className="text-muted-foreground">{s.negative ? "is not" : "is"}</span>
											<Mark control={s.control} value={s.value} />
											<span className="font-medium">{title(s.value)}</span>
										</CommandItem>
									))}
								</CommandGroup>
							)}
							{suggestions.length === 0 ? null : <CommandSeparator />}
							<CommandGroup heading="Fields">
								{filters
									.filter((c) =>
										c.label
											.toLowerCase()
											.includes(query.trim().toLowerCase().split(/\s+/)[0] ?? ""),
									)
									.map((c) => {
										const Icon = ICONS[c.id] ?? ListFilter;
										const set = current(c.id);
										return (
											<CommandItem
												key={c.id}
												value={c.id}
												onSelect={() => {
													setField(c);
												}}
											>
												<Icon className="text-muted-foreground" />
												{c.label}
												{set === undefined ? null : (
													<span className="ml-auto text-[11px] text-brand">
														{String(set.values.length)} set
													</span>
												)}
											</CommandItem>
										);
									})}
							</CommandGroup>
						</CommandList>
						<div className="flex items-center gap-3 border-border border-t px-3 py-2 text-[11px] text-muted-foreground">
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
				) : NUMBER_CONTROLS[field.id] !== undefined ? (
					<NumberPicker
						control={field}
						pick={current(field.id)}
						onPick={(p) => {
							setPick(field.id, p);
							close();
						}}
					/>
				) : (
					<ValueList
						autoFocus
						control={field}
						chosen={current(field.id)?.values ?? []}
						header={
							<button
								type="button"
								onClick={() => {
									setField(null);
								}}
								className="flex items-center gap-1.5 border-border border-b px-3 py-2 text-left text-[12px] text-muted-foreground hover:text-foreground"
							>
								<ArrowLeft className="size-3" /> {field.label}
							</button>
						}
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
				)}
			</PopoverContent>
		</Popover>
	);
}

/* ---------------------------------------------------------------- the bar */

export function AcmeFilterBar({ controls, picks, onChange }: FilterBarProps) {
	const [adding, setAdding] = useState(false);
	// One picker open at a time, kept open while its chip turns from empty to set.
	const [openId, setOpenId] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const order = useRef<string[]>([]);
	const setPick = (id: string, pick: Picks[string] | undefined) => {
		const next: Picks = { ...picks };
		if (pick === undefined) delete next[id];
		else next[id] = pick;
		order.current = [...order.current.filter((x) => x !== id), ...(pick === undefined ? [] : [id])];
		onChange(next);
	};
	// F opens the filter menu; Shift+F removes the filter set last.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest("input, textarea, [contenteditable], [role=dialog]")) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
			e.preventDefault();
			if (e.shiftKey) {
				const last = order.current.at(-1) ?? Object.keys(picks).at(-1);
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
	return (
		<div className="flex flex-wrap items-center gap-1.5 pb-1" role="toolbar" aria-label="Filters">
			{date === undefined ? null : (
				<DateChip
					control={date}
					pick={datePick}
					onPick={(r) => {
						setPick(date.id, r);
					}}
				/>
			)}
			{filters.map((c) => {
				const pick = pickOf(c.id);
				const openProps = {
					open: openId === c.id,
					setOpen: (o: boolean) => {
						setOpenId(o ? c.id : null);
					},
				};
				return pick === undefined ? (
					<EmptyChip
						key={c.id}
						control={c}
						{...openProps}
						onPick={(p) => {
							setPick(c.id, p);
						}}
					/>
				) : (
					<FilterChip
						key={c.id}
						control={c}
						pick={pick}
						{...openProps}
						onPick={(p) => {
							setPick(c.id, p);
						}}
					/>
				);
			})}
			<AddFilter
				controls={controls}
				picks={picks}
				setPick={setPick}
				open={adding}
				onOpenChange={setAdding}
			/>
			<div className="ml-auto flex items-center gap-1">
				{any ? (
					<>
						<span className="mr-1 text-[12px] text-muted-foreground">Your view</span>
						<Button
							variant="ghost"
							size="xs"
							onClick={() => {
								order.current = [];
								onChange({});
							}}
						>
							<RotateCcw />
							Reset
						</Button>
					</>
				) : null}
				<Button
					variant="ghost"
					size="xs"
					onClick={() => {
						void navigator.clipboard.writeText(globalThis.location.href).then(() => {
							setCopied(true);
							setTimeout(() => {
								setCopied(false);
							}, 1500);
						});
					}}
				>
					{copied ? <Check /> : <Link2 />}
					{copied ? "Copied" : "Copy link"}
				</Button>
			</div>
		</div>
	);
}
