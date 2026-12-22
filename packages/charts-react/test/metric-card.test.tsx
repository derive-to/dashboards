import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MetricCard } from "../src/index";

afterEach(cleanup);

it("makes the entire card one button with a controlled pressed state", () => {
	const onSelect = vi.fn<() => void>();
	render(
		<MetricCard
			label="Replay rate"
			value="90%"
			detail="9 of 10 players"
			onSelect={onSelect}
			selected
		/>,
	);
	const button = screen.getByRole("button", {
		name: "Replay rate 90% 9 of 10 players",
		pressed: true,
	});
	expect(button.getAttribute("type")).toBe("button");
	fireEvent.click(screen.getByText("9 of 10 players"));
	expect(onSelect).toHaveBeenCalledTimes(1);
});
it("keeps missing data distinct from zero without adding a focus target", () => {
	render(
		<>
			<MetricCard label="Starts" value={0} />
			<MetricCard label="Rate" value={null} />
		</>,
	);
	expect(screen.getByText("0")).toBeTruthy();
	expect(screen.getByText("—")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
});
it.each([NaN, Infinity, -Infinity])("does not present %s as a measurement", (value) => {
	render(<MetricCard label="Rate" value={value} />);
	expect(screen.getByText("—")).toBeTruthy();
});
