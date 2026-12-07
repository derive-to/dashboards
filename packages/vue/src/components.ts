import type { MotionMode } from "@derive-to/dashboards-react";
import {
	defineComponent,
	h,
	onBeforeUnmount,
	type SlotsType,
	shallowRef,
	useId,
	type VNodeChild,
	watchEffect,
} from "vue";
import type { Shown } from "./parts";
import { dashboardProps, exploreProps, given, listProps } from "./props";
import { useProvided } from "./provider";
import type { Words } from "./words";

// A dashboard and the list of dashboards as Vue components. Each owns one element on the Vue
// page and has React draw into it; what it is given is passed on as React's props, and drawn
// again when any of it changes. Until React has drawn, the component shows what React will
// show first, so the page does not jump when it takes over.

/** Where a part is: React on its way, drawn, or not drawn after all. */
type State = { now: "loading" } | { now: "drawn" } | { now: "failed"; error: unknown };

/** What a host may draw in a part's place: its own skeleton, and its own words for a failure. */
type PartSlots = SlotsType<{
	/** Shown until React has drawn the part. */
	loading?: () => VNodeChild;
	/** Shown when React could not be loaded, or the part threw; `retry` tries again. */
	error?: (failed: { error: unknown; retry: () => void }) => VNodeChild;
}>;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- how Vue is told a component's slots: the value is never read, only its type
const SLOTS = Object as PartSlots;

type Slots = {
	loading?: () => VNodeChild;
	error?: (failed: { error: unknown; retry: () => void }) => VNodeChild;
};

/**
 * A dashboard before its document is read, as the React component draws it (`DashboardLoading`):
 * the same markup, so the theme draws the same skeleton and React's takes its place unseen.
 * `test/loading.laws.test.tsx` holds the two to each other.
 */
const skeleton = (words: Words, mode: MotionMode): VNodeChild =>
	h(
		"div",
		{ class: "dd-dashboard dd-dashboard-loading", "data-dd-motion": mode, "aria-busy": "true" },
		[
			h("p", { class: "dd-tile-state", role: "status" }, words.loading),
			h("div", { class: "dd-skeleton", "aria-hidden": "true" }, [h("span"), h("span"), h("span")]),
		],
	);

/** A part that could not be drawn says so, and offers to try again, as a failed read does. */
const failure = (said: string, again: string, retry: () => void): VNodeChild =>
	h("div", { class: "dd-tile-error", role: "alert" }, [
		said,
		" ",
		h("button", { type: "button", class: "dd-button dd-quiet", onClick: retry }, again),
	]);

/**
 * One part of the provider's island, in an element of this component's own. The part is shown
 * once the element is on the page, and again whenever a prop changes; it is taken away with
 * the component. Returns what the component draws: the element React draws in, and beside it
 * what stands in for the part until React has drawn it, or when it could not.
 */
function usePart(a: {
	shown: () => Shown;
	slots: Slots;
	loading: (words: Words, mode: MotionMode) => VNodeChild;
	failed: (words: Words) => string;
}) {
	const { island, words, motionMode } = useProvided();
	const key = useId();
	const at = shallowRef<HTMLElement>();
	const state = shallowRef<State>({ now: "loading" });
	const attempt = shallowRef(0);
	const onDrawn = () => {
		state.value = { now: "drawn" };
	};
	const onFailed = (error: unknown) => {
		state.value = { now: "failed", error };
	};
	const retry = () => {
		state.value = { now: "loading" };
		attempt.value += 1;
	};
	// After the page is drawn, so the element is there; never on a server.
	watchEffect(
		() => {
			if (at.value === undefined) return;
			island.show({ ...a.shown(), key, at: at.value, attempt: attempt.value, onDrawn, onFailed });
		},
		{ flush: "post" },
	);
	onBeforeUnmount(() => {
		island.hide(key);
	});
	const before = (now: State): VNodeChild => {
		if (now.now === "drawn") return null;
		const said = words();
		if (now.now === "loading") return a.slots.loading?.() ?? a.loading(said, motionMode());
		return (
			a.slots.error?.({ error: now.error, retry }) ??
			failure(a.failed(said), said.drillRetry, retry)
		);
	};
	return () =>
		h("div", { "data-dd-island": state.value.now }, [
			// React's, and no box of its own: what React draws lies in the component's element as
			// the stand-in does. Vue gives it no children, so it never touches what React put there.
			h("div", { key: "at", ref: at, style: { display: "contents" } }),
			before(state.value),
		]);
}

/**
 * A dashboard by id, as the React `<Dashboard>` draws it, with the same props. A callback is
 * a listener in a template: `@view-change`, `@publish`, `@removed`, `@copied`, `@drill`,
 * `@item`, `@explore`. Keep the view in a `shallowRef` and set it whole from `@view-change`: a prop is
 * drawn again when it is another object, not when the one it holds is changed in place.
 */
export const Dashboard = defineComponent({
	name: "DeriveDashboard",
	props: dashboardProps,
	slots: SLOTS,
	setup(props, { slots }) {
		return usePart({
			shown: () => ({ kind: "dashboard", props: given(props) }),
			slots,
			loading: skeleton,
			failed: (words) => words.dashboardFailed,
		});
	},
});

/**
 * Every dashboard the viewer can open, as the React `<DashboardList>` draws it: `@open` gets
 * the id of the one picked or made. Under the same provider as a `<Dashboard>`, it is fresh
 * when that dashboard is published, renamed or removed.
 */
export const DashboardList = defineComponent({
	name: "DeriveDashboardList",
	props: listProps,
	slots: SLOTS,
	setup(props, { slots }) {
		return usePart({
			shown: () => ({ kind: "list", props: given(props) }),
			slots,
			loading: () => null,
			failed: (words) => words.listFailed,
		});
	},
});

/**
 * Explore, as the React `<Explore>` draws it: the widget builder as a page of its own, to ask
 * a new question and keep it (Add to dashboard, Copy link, Save to tile). Keep its state in a
 * `shallowRef`, set whole from `@state-change`, and the tile it came from (`from`, what
 * `<Dashboard @explore>` hands over); `@open-dashboard` opens a dashboard in edit mode.
 */
export const Explore = defineComponent({
	name: "DeriveExplore",
	props: exploreProps,
	slots: SLOTS,
	setup(props, { slots }) {
		return usePart({
			shown: () => ({ kind: "explore", props: given(props) }),
			slots,
			loading: () => null,
			failed: (words) => words.exploreFailed,
		});
	},
});
