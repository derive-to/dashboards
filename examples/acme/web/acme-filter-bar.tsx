// Acme's filter bar: the shadcn registry bar as installed by `npx shadcn add …/filter-bar.json`,
// plus the two things only Acme knows: an icon per filter and people's initials.
import type { Primitive } from "derive-dashboards/core";
import type { FilterBarProps } from "derive-dashboards/react";
import { CalendarDays, CircleDashed, Clock3, SignalHigh, UserRound } from "lucide-react";
import { DashboardFilterBar } from "@/components/filter-bar";

const ICONS = {
	range: CalendarDays,
	status: CircleDashed,
	priority: SignalHigh,
	assignee: UserRound,
	hours: Clock3,
};

function initials(value: Primitive) {
	return String(value)
		.split(/\s+/)
		.slice(0, 2)
		.map((w) => w[0] ?? "")
		.join("")
		.toUpperCase();
}

export function AcmeFilterBar(props: FilterBarProps) {
	return (
		<DashboardFilterBar
			{...props}
			icons={ICONS}
			renderMark={(control, value) =>
				control.id === "assignee" && value !== null ? (
					<span
						aria-hidden
						className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-[8px] text-brand"
					>
						{initials(value)}
					</span>
				) : undefined
			}
			formatValue={(control, value) =>
				control.id === "assignee" && value === null ? "Unassigned" : undefined
			}
		/>
	);
}
