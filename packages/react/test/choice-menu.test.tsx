import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ChoiceMenu } from "../src/filters/choice-menu";

const items = [
	{ id: "day", label: "Day" },
	{ id: "week", label: "Week" },
	{ id: "month", label: "Month" },
	{ id: "quarter", label: "Quarter" },
] as const;

afterEach(cleanup);

function open(chosen: (typeof items)[number]["id"] | undefined) {
	const onPick = vi.fn();
	render(<ChoiceMenu label="Grain" items={items} chosen={chosen} onPick={onPick} />);
	const button = screen.getByRole("button", { name: "Grain" });
	fireEvent.click(button);
	return { button, onPick, menu: screen.getByRole("menu", { name: "Grain" }) };
}

const focused = () => document.activeElement?.textContent;
const press = (menu: HTMLElement, key: string) => fireEvent.keyDown(menu, { key });

it("reads the chosen value on a button that says what it opens", () => {
	const { button } = open("week");
	expect(button.getAttribute("aria-haspopup")).toBe("menu");
	expect(button.getAttribute("aria-expanded")).toBe("true");
	expect(button.textContent).toBe("Week");
	const described = document.getElementById(button.getAttribute("aria-describedby") ?? "");
	expect(described?.textContent).toBe("Week");
});

it("is not described twice while nothing is chosen", () => {
	const { button } = open(undefined);
	expect(button.textContent).toBe("Grain");
	expect(button.hasAttribute("aria-describedby")).toBe(false);
});

it("ticks the chosen item and gives only that one a tab stop", () => {
	open("week");
	const radios = screen.getAllByRole("menuitemradio");
	expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual([
		"false",
		"true",
		"false",
		"false",
	]);
	expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
});

it("moves with the arrows, Home and End, and wraps", () => {
	const { menu } = open("week");
	screen.getByRole("menuitemradio", { name: "Week" }).focus();
	press(menu, "ArrowDown");
	expect(focused()).toBe("Month");
	press(menu, "End");
	expect(focused()).toBe("Quarter");
	press(menu, "ArrowDown");
	expect(focused()).toBe("Day");
	press(menu, "ArrowUp");
	expect(focused()).toBe("Quarter");
	press(menu, "Home");
	expect(focused()).toBe("Day");
});

it("goes to the next item that starts with a typed letter", () => {
	const { menu } = open("week");
	screen.getByRole("menuitemradio", { name: "Day" }).focus();
	press(menu, "m");
	expect(focused()).toBe("Month");
	press(menu, "q");
	expect(focused()).toBe("Quarter");
});

it("picks a new choice once and closes", () => {
	const { onPick } = open("week");
	fireEvent.click(screen.getByRole("menuitemradio", { name: "Month" }));
	expect(onPick).toHaveBeenCalledExactlyOnceWith("month");
	expect(screen.queryByRole("menu")).toBeNull();
});

it("does not pick the choice it already has", () => {
	const { onPick } = open("week");
	fireEvent.click(screen.getByRole("menuitemradio", { name: "Week" }));
	expect(onPick).not.toHaveBeenCalled();
	expect(screen.queryByRole("menu")).toBeNull();
});

it("closes on Tab and on Escape without a pick", () => {
	const first = open("week");
	screen.getByRole("menuitemradio", { name: "Week" }).focus();
	press(first.menu, "Tab");
	expect(screen.queryByRole("menu")).toBeNull();
	fireEvent.click(first.button);
	screen.getByRole("menuitemradio", { name: "Week" }).focus();
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	expect(screen.queryByRole("menu")).toBeNull();
	expect(first.onPick).not.toHaveBeenCalled();
});

it("opens from the keyboard with an arrow", () => {
	const { button } = open("week");
	fireEvent.click(button);
	expect(screen.queryByRole("menu")).toBeNull();
	fireEvent.keyDown(button, { key: "ArrowDown" });
	expect(screen.queryByRole("menu", { name: "Grain" })).not.toBeNull();
});
