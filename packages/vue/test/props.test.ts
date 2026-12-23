import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h, reactive } from "vue";
import { dashboardProps, exploreProps, given, listProps, settingsProps } from "../src/props";
import { mount } from "./mounted";

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
});

/** What `given` makes of a component's props, as Vue holds them, when a host passes `passed`. */
function react(passed: { id: string } & Record<string, unknown>) {
	const seen: Record<string, unknown>[] = [];
	const Probe = defineComponent({
		props: dashboardProps,
		setup(props) {
			seen.push(given(props));
			return () => null;
		},
	});
	open.push(mount(() => h(Probe, passed)).unmount);
	const [first] = seen;
	if (first === undefined) throw new Error("The probe was not set up.");
	return first;
}

describe("the props a host gave, as React takes them", () => {
	it("leaves out what was left out, and hands on the host's own objects, not Vue's views of them", () => {
		const view = { picks: {} };
		const onViewChange = () => {};
		// An object the host keeps in a ref reaches the component through Vue's proxy.
		const props = react({ id: "default:overview", view: reactive(view), onViewChange });
		expect(Object.keys(props).toSorted()).toEqual(["id", "onViewChange", "view"]);
		expect(props.view).toBe(view);
		expect(props.onViewChange).toBe(onViewChange);
	});

	it("keeps false, which is not the same as left out", () => {
		expect(react({ id: "a", editable: false, starterLayout: false, drill: false })).toEqual({
			id: "a",
			editable: false,
			starterLayout: false,
			drill: false,
		});
	});

	it("reads a bare attribute as true, as Vue does for a boolean", () => {
		expect(react({ id: "a", editable: "" })).toEqual({ id: "a", editable: true });
	});
});

describe("how the props are declared", () => {
	it("gives every boolean an undefined default, so Vue does not read one left out as false", () => {
		const all = { ...dashboardProps, ...listProps, ...exploreProps, ...settingsProps };
		const booleans = Object.entries(all).filter(([, prop]) => [prop.type].flat().includes(Boolean));
		expect(booleans.map(([name]) => name).toSorted()).toEqual([
			"context",
			"csv",
			"deferTiles",
			"drill",
			"editable",
			"filterBar",
			"header",
			"local",
			"notes",
			"startEditing",
			"starterLayout",
		]);
		expect(booleans.filter(([, prop]) => !Object.hasOwn(prop, "default"))).toEqual([]);
	});
});
