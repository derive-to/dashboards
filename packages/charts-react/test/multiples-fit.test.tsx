import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MultiplesTile } from "../src/index";
import { multiplesPlan } from "../src/kinds/multiples";
import { tileEnv, tileProps } from "./answer-parts";
import { weeklyByStatus } from "./answers";

afterEach(cleanup);

// A multiples tile told to fit is as tall as its panels ask (`Scene.natural`): a panel for every
// series at its best shape. Before its box is measured it is asked at a usual tile's width
// (640). One not told to fit fills the box it is given, as before.

const props = tileProps(weeklyByStatus, "multiples");

/** The height the tile's panels ask for at a usual tile's width. */
const asked = () =>
	multiplesPlan(props)?.draw({ ...tileEnv({ width: 640, height: 360 }), sizing: true }).natural;

const stage = (container: HTMLElement) => container.querySelector<HTMLElement>(".dd-c-stage");

describe("a multiples tile", () => {
	it("told to fit, is drawn at its panels' natural height and says it sizes itself", () => {
		const natural = asked();
		expect(natural).toBeGreaterThan(0);
		const { container } = render(<MultiplesTile {...props} fit />);
		expect(stage(container)?.style.height).toBe(`${String(natural)}px`);
		expect(screen.getByRole("group").dataset["fit"]).toBe("content");
	});

	it("not told to fit, keeps the height its box gives it", () => {
		const { container } = render(<MultiplesTile {...props} />);
		expect(stage(container)?.style.height).toBe("");
		expect(screen.getByRole("group").dataset["fit"]).toBeUndefined();
		expect(screen.getByRole("group").style.height).toBe("100%");
	});
});
