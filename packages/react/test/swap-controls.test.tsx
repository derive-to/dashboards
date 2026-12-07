import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { forwardRef, type ReactNode, useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
	type CheckboxProps,
	type Components,
	DashboardsProvider,
	type InputProps,
	type PopoverProps,
	type SelectProps,
	type TextareaProps,
} from "../src";
import { ChoiceMenu } from "../src/filters/choice-menu";
import { Popover } from "../src/filters/popover";
import { Checkbox, Input, Textarea } from "../src/primitives";
import { fakeClient } from "./fake";
import { draw, option } from "./filter-fixtures";

afterEach(cleanup);

const OwnPopover = (props: PopoverProps) =>
	props.open ? (
		<div data-own="popover" role="dialog" aria-label={props.label}>
			{props.children}
		</div>
	) : null;

/** A host's own controls, each marked so a test can tell it from the kit's. */
const own: Partial<Components> = {
	Select: (props: SelectProps) => (
		<select
			data-own="select"
			aria-label={props.label}
			value={props.chosen ?? ""}
			onChange={(e) => {
				props.onPick(e.target.value);
			}}
		>
			{props.items.map((item) => (
				<option key={item.id} value={item.id}>
					{item.label}
				</option>
			))}
		</select>
	),
	// forwardRef, so the kit's ref reaches them on React 18 as on 19.
	Input: forwardRef<HTMLInputElement, InputProps>(function OwnInput(props, ref) {
		return <input data-own="input" ref={ref} {...props} />;
	}),
	Textarea: forwardRef<HTMLTextAreaElement, TextareaProps>(function OwnTextarea(props, ref) {
		return <textarea data-own="textarea" ref={ref} {...props} />;
	}),
	Checkbox: (props: CheckboxProps) => (
		<button
			type="button"
			data-own="checkbox"
			aria-pressed={props.checked}
			onClick={() => {
				props.onChange(!props.checked);
			}}
		>
			{props.children}
		</button>
	),
	Popover: OwnPopover,
};

function host(node: ReactNode, components: Partial<Components> = {}) {
	return render(
		<DashboardsProvider client={fakeClient([])} locale="en-US" components={components}>
			{node}
		</DashboardsProvider>,
	);
}

const grains = [
	{ id: "day", label: "Day" },
	{ id: "week", label: "Week" },
] as const;

it("draws the host's Select, and reads its pick back to the kit's own ids", () => {
	const onPick = vi.fn<(id: "day" | "week") => void>();
	host(<ChoiceMenu label="Grain" items={grains} chosen="week" onPick={onPick} />, own);
	const select = screen.getByRole("combobox", { name: "Grain" });
	expect(select.dataset["own"]).toBe("select");
	fireEvent.change(select, { target: { value: "day" } });
	expect(onPick).toHaveBeenCalledExactlyOnceWith("day");
	fireEvent.change(select, { target: { value: "week" } });
	expect(onPick).toHaveBeenCalledOnce();
});

it("draws the kit's own menu where the host gives no Select", () => {
	host(
		<ChoiceMenu
			label="Grain"
			items={grains}
			chosen="week"
			onPick={vi.fn<(id: string) => void>()}
		/>,
	);
	expect(screen.getByRole("button", { name: "Grain" }).getAttribute("aria-haspopup")).toBe("menu");
});

it("draws the host's Input and Textarea, and hands them the kit's ref", () => {
	const Field = () => {
		const ref = useRef<HTMLInputElement>(null);
		return (
			<>
				<Input ref={ref} aria-label="Name" defaultValue="Ada" />
				<button type="button" onClick={() => ref.current?.focus()}>
					Focus name
				</button>
				<Textarea aria-label="Note" />
			</>
		);
	};
	const { container } = host(<Field />, own);
	expect(container.querySelector("[data-own=input]")).toBe(
		screen.getByRole("textbox", { name: "Name" }),
	);
	expect(container.querySelector("[data-own=textarea]")).toBe(
		screen.getByRole("textbox", { name: "Note" }),
	);
	fireEvent.click(screen.getByRole("button", { name: "Focus name" }));
	expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
});

it("draws the host's Checkbox and hands it the new state", () => {
	const onChange = vi.fn<(checked: boolean) => void>();
	host(
		<Checkbox checked={false} onChange={onChange}>
			Hide empty
		</Checkbox>,
		own,
	);
	fireEvent.click(screen.getByRole("button", { name: "Hide empty" }));
	expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
});

it("draws the kit's own checkbox and label where the host gives none", () => {
	const onChange = vi.fn<(checked: boolean) => void>();
	host(
		<Checkbox checked onChange={onChange}>
			Hide empty
		</Checkbox>,
	);
	fireEvent.click(screen.getByRole("checkbox", { name: "Hide empty" }));
	expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
});

it("draws the host's Popover for every panel the kit opens", () => {
	const Panel = () => {
		const anchor = useRef<HTMLButtonElement>(null);
		return (
			<>
				<button type="button" ref={anchor}>
					Open
				</button>
				<Popover anchor={anchor} open onClose={vi.fn<() => void>()} label="Filter">
					Inside
				</Popover>
			</>
		);
	};
	const { container } = host(<Panel />, own);
	const panel = container.querySelector("[data-own=popover]");
	expect(panel?.textContent).toBe("Inside");
	// The kit's content keeps the kit's type and sizes inside the host's panel.
	expect(panel?.firstElementChild?.className).toBe("dd-fb");
});

it("draws a filter's is / is not with the host's Select too", async () => {
	const seen = draw({}, {}, own);
	fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
	fireEvent.click(await option("review"));
	const operator = screen.getByRole("combobox", { name: /Status operator/u });
	expect(operator.dataset["own"]).toBe("select");
	fireEvent.change(operator, { target: { value: "not" } });
	expect(seen.at(-1)).toEqual({ status: { op: "notEquals", values: ["review"] } });
});

it("draws the kit's panel inside the open dialog that holds its anchor", () => {
	const onClose = vi.fn<() => void>();
	const Panel = () => {
		const anchor = useRef<HTMLButtonElement>(null);
		return (
			<dialog open aria-label="Drill">
				<button type="button" ref={anchor}>
					More
				</button>
				<Popover anchor={anchor} open onClose={onClose} label="More fields">
					<button type="button">Owner</button>
				</Popover>
			</dialog>
		);
	};
	host(<Panel />);
	const panel = screen.getByRole("dialog", { name: "More fields" });
	expect(panel.parentElement).toBe(screen.getByRole("dialog", { name: "Drill" }));
	const owner = screen.getByRole("button", { name: "Owner" });
	owner.focus();
	// Escape closes the panel and is not also the dialog's own cancel.
	expect(fireEvent.keyDown(owner, { key: "Escape" })).toBe(false);
	expect(onClose).toHaveBeenCalledOnce();
});

it("focuses the chosen item of the kit's menu inside the host's Popover", () => {
	host(
		<ChoiceMenu
			label="Grain"
			items={grains}
			chosen="week"
			onPick={vi.fn<(id: string) => void>()}
		/>,
		{ Popover: OwnPopover },
	);
	fireEvent.click(screen.getByRole("button", { name: "Grain" }));
	expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Week" }));
});

it("names the kit's menu by its label, with or without a label element for it", () => {
	host(
		<>
			<span>Title</span>
			<ChoiceMenu
				id="title-field"
				label="Title"
				items={grains}
				chosen="week"
				onPick={vi.fn<(id: string) => void>()}
			/>
		</>,
	);
	expect(screen.getByRole("button", { name: "Title" }).id).toBe("title-field");
});
