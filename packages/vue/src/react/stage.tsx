import { CHARTS_RENDERERS } from "@derive-to/dashboards-charts-react";
import {
	Dashboard,
	DashboardList,
	DashboardsProvider,
	Explore,
	type LinkComponent,
	type LinkProps,
	type TileError,
} from "@derive-to/dashboards-react";
import {
	Component,
	type MouseEvent,
	type ReactNode,
	useCallback,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Part, Settings, Stage, Told } from "../parts";

// The React side of the island, and the only file of this package that imports React: the Vue
// side asks for it when a dashboard is first shown. One root holds one provider; each part is
// drawn through a portal into the element its Vue component owns, so the parts share the
// provider and its cache while each sits where the Vue page put it.

/** A click the app's router may take: a plain left click that nothing has taken yet. */
const plain = (event: MouseEvent<HTMLAnchorElement>) =>
	!event.defaultPrevented &&
	event.button === 0 &&
	!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** Whether a link stays in this app: one to another origin is the browser's to open. */
const here = (href: string) =>
	new URL(href, globalThis.location.href).origin === globalThis.location.origin;

/**
 * A link that goes through the Vue app's router. It is one component for as long as the island
 * lives, whatever function the host passes on each of its own renders, so the links drawn are
 * not made again.
 */
function useRouted(navigate: Settings["navigate"]): LinkComponent | undefined {
	const latest = useRef(navigate);
	latest.current = navigate;
	const routed = useMemo(
		(): LinkComponent =>
			function Routed({ href, className, children, onClick }: LinkProps) {
				return (
					<a
						href={href}
						className={className}
						onClick={(event) => {
							onClick?.(event);
							const go = latest.current;
							if (go === undefined || !plain(event) || !here(href)) return;
							event.preventDefault();
							go(href);
						}}
					>
						{children}
					</a>
				);
			},
		[],
	);
	return navigate === undefined ? undefined : routed;
}

/** Whether two lists hold the same values in the same places. */
const same = (a: readonly unknown[], b: readonly unknown[]) =>
	a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/**
 * Catches what throws under it and tells `onFailed`, drawing nothing in its place: the Vue
 * components say what failed, in theirs. It draws again when `again` holds another value than
 * it did when it failed (the part was tried again, the provider was given other settings).
 * React has no way to catch a child's error but a class.
 */
class Guard extends Component<
	{ again: readonly unknown[]; onFailed: (error: unknown) => void; children: ReactNode },
	{ failed: boolean }
> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override componentDidCatch(error: unknown) {
		this.props.onFailed(error);
	}

	override componentDidUpdate(before: { again: readonly unknown[] }) {
		if (this.state.failed && !same(before.again, this.props.again))
			this.setState({ failed: false });
	}

	override render() {
		return this.state.failed ? null : this.props.children;
	}
}

/**
 * One part, and word to its Vue component once it is on the page. A dashboard is keyed by its
 * id, so another id starts another dashboard, as `<Dashboard key={id}>` does in a React app.
 */
function Drawn({ part }: { part: Part }) {
	const { onDrawn } = part;
	useLayoutEffect(() => {
		onDrawn();
	}, [onDrawn]);
	if (part.kind === "list") return <DashboardList {...part.props} />;
	if (part.kind === "explore") return <Explore {...part.props} />;
	return <Dashboard key={part.props.id} {...part.props} />;
}

/**
 * The provider, with the chart tiles a dashboard draws, and every part in its own element. A
 * part that throws is caught on its own, so the parts beside it stay; a tile whose renderer
 * throws is caught by the tile, which says so, and `onError` is told of both.
 */
function Island(props: { settings: Settings; parts: readonly Part[]; onError: Told }) {
	const { navigate, renderers, link, ...rest } = props.settings;
	const all = useMemo(() => ({ ...CHARTS_RENDERERS, ...renderers }), [renderers]);
	const routed = useRouted(navigate);
	const drawn = link ?? routed;
	const { onError } = props;
	// A tile that threw is told with the tile it threw in, after what it threw.
	const tileFailed = useCallback<(failed: TileError) => void>(
		({ error, ...tile }) => {
			onError(error, tile);
		},
		[onError],
	);
	return (
		<DashboardsProvider
			{...rest}
			renderers={all}
			onError={tileFailed}
			{...(drawn === undefined ? {} : { link: drawn })}
		>
			{props.parts.map((part) =>
				createPortal(
					<Guard
						again={[part.attempt]}
						onFailed={(error) => {
							part.onFailed(error);
							props.onError(error);
						}}
					>
						<Drawn part={part} />
					</Guard>,
					part.at,
					part.key,
				),
			)}
		</DashboardsProvider>
	);
}

/**
 * Opens the island's one React root, on an element of its own that is never on the page: all
 * that is seen is drawn through the portals. `onError` hears of a part that threw. What throws
 * above the parts (the provider, given a client that is not there yet) leaves none of them
 * drawn, so each is told, and `onError` once; the whole is tried again when a part is, or when
 * the provider's settings change.
 */
export function openStage(onError: Told): Stage {
	const root = createRoot(document.createElement("div"));
	return {
		draw: (settings, parts) => {
			const tries = parts.reduce((sum, part) => sum + part.attempt, 0);
			root.render(
				<Guard
					again={[settings, tries]}
					onFailed={(error) => {
						for (const part of parts) part.onFailed(error);
						onError(error);
					}}
				>
					<Island settings={settings} parts={parts} onError={onError} />
				</Guard>,
			);
		},
		close: () => {
			root.unmount();
		},
	};
}
