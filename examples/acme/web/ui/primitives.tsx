// shadcn/ui primitives (new-york, Tailwind v4), copied in the way `shadcn add` would: Button,
// Popover, Command and Calendar. Only what the filter bar uses.
import { type ClassValue, clsx } from "clsx";
import { Command as CommandPrimitive } from "cmdk";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { DayPicker } from "react-day-picker";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

type ButtonProps = ComponentProps<"button"> & {
	variant?: "default" | "outline" | "ghost";
	size?: "sm" | "xs" | "icon";
};

export function Button({ className, variant = "default", size = "sm", ...props }: ButtonProps) {
	return (
		<button
			type="button"
			className={cn(
				"inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0",
				variant === "default" && "bg-primary text-primary-foreground hover:bg-primary/90",
				variant === "outline" &&
					"border border-border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground",
				variant === "ghost" && "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
				size === "sm" && "h-8 px-3",
				size === "xs" && "h-7 px-2",
				size === "icon" && "size-7",
				className,
			)}
			{...props}
		/>
	);
}

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export function PopoverContent({
	className,
	align = "start",
	sideOffset = 6,
	...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Content
				align={align}
				sideOffset={sideOffset}
				className={cn(
					"z-50 animate-in rounded-lg border border-border bg-popover text-popover-foreground shadow-lg shadow-black/5 outline-none",
					className,
				)}
				{...props}
			/>
		</PopoverPrimitive.Portal>
	);
}

export function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
	return (
		<CommandPrimitive
			className={cn("flex w-full flex-col overflow-hidden text-[13px]", className)}
			{...props}
		/>
	);
}

export function CommandInput({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Input>) {
	return (
		<div className="flex h-9 items-center gap-2 border-b border-border px-3">
			<Search className="size-3.5 shrink-0 text-muted-foreground" />
			<CommandPrimitive.Input
				className={cn(
					"flex h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground",
					className,
				)}
				{...props}
			/>
		</div>
	);
}

export function CommandList({ className, ...props }: ComponentProps<typeof CommandPrimitive.List>) {
	return (
		<CommandPrimitive.List
			className={cn("max-h-72 scroll-py-1 overflow-y-auto overflow-x-hidden p-1", className)}
			{...props}
		/>
	);
}

export function CommandEmpty(props: ComponentProps<typeof CommandPrimitive.Empty>) {
	return <CommandPrimitive.Empty className="py-6 text-center text-muted-foreground" {...props} />;
}

export function CommandGroup({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
	return (
		<CommandPrimitive.Group
			className={cn(
				"overflow-hidden p-0.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted-foreground",
				className,
			)}
			{...props}
		/>
	);
}

export function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
	return (
		<CommandPrimitive.Item
			className={cn(
				"relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0",
				className,
			)}
			{...props}
		/>
	);
}

export function CommandSeparator(props: ComponentProps<typeof CommandPrimitive.Separator>) {
	return <CommandPrimitive.Separator className="-mx-1 my-1 h-px bg-border" {...props} />;
}

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
	return (
		<kbd
			className={cn(
				"pointer-events-none inline-flex h-4 min-w-4 select-none items-center justify-center rounded border border-border bg-muted px-1 font-medium font-sans text-[10px] text-muted-foreground",
				className,
			)}
			{...props}
		/>
	);
}

export function Calendar({ className, classNames, ...props }: ComponentProps<typeof DayPicker>) {
	return (
		<DayPicker
			showOutsideDays
			className={cn("p-3 text-[13px]", className)}
			classNames={{
				months: "relative flex gap-6",
				month: "flex flex-col gap-3",
				month_caption: "flex h-7 items-center justify-center font-medium",
				nav: "absolute inset-x-0 top-0 flex items-center justify-between",
				button_previous:
					"inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent",
				button_next:
					"inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent",
				weekdays: "flex",
				weekday: "w-8 text-center font-normal text-[11px] text-muted-foreground",
				week: "mt-1 flex w-full",
				day: "relative size-8 p-0 text-center [&:has([aria-selected])]:bg-accent first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md",
				day_button:
					"inline-flex size-8 items-center justify-center rounded-md hover:bg-accent aria-selected:opacity-100",
				range_start:
					"rounded-l-md bg-accent [&>button]:bg-primary [&>button]:text-primary-foreground",
				range_end:
					"rounded-r-md bg-accent [&>button]:bg-primary [&>button]:text-primary-foreground",
				range_middle: "[&>button]:rounded-none",
				today: "[&>button]:font-semibold [&>button]:text-brand",
				outside: "text-muted-foreground/50",
				disabled: "text-muted-foreground opacity-40",
				hidden: "invisible",
				...classNames,
			}}
			components={{
				Chevron: ({ orientation }) =>
					orientation === "left" ? (
						<ChevronLeft className="size-4" />
					) : (
						<ChevronRight className="size-4" />
					),
			}}
			{...props}
		/>
	);
}
