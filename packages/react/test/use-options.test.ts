import { defineKind } from "@derive-to/dashboards-core";
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { z } from "zod";
import { useOptions } from "../src/kinds/useOptions";

const ticket = defineKind("ticket", {
	label: "Ticket",
	options: z.object({
		name: z.string().min(1),
		seats: z.string().regex(/^\d+$/u).transform(Number),
	}),
	queries: {},
	start: () => ({ options: { name: "Opera", seats: "2" }, size: { w: 3, h: 2 } }),
});

it("gives each option as its kind reads it, and only the one that does not fit as typed", () => {
	const typed = [
		{ name: "Opera", seats: "2" },
		{ name: "", seats: "2" },
		{ name: "", seats: "3" },
		{ name: "", seats: "x" },
	];
	const { result, rerender } = renderHook(
		({ display }: { display: Record<string, string> | undefined }) =>
			useOptions(ticket, display, true),
		{ initialProps: { display: typed[0] } },
	);
	const seen = typed.map((display) => {
		rerender({ display });
		return result.current.options;
	});
	expect(seen).toEqual([
		{ name: "Opera", seats: 2 },
		{ name: "", seats: 2 },
		{ name: "", seats: 3 },
		{ name: "", seats: "x" },
	]);
});
