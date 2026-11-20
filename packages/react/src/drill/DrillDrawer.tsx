import { createContext, type ReactNode, useEffect, useRef } from "react";

export const InDrillDrawer = createContext(false);

/** The built-in inspector owns focus while open. A host placing DrillPanel itself owns its surface. */
export function DrillDrawer(props: { title: string; close: () => void; children: ReactNode }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const pressedOutside = useRef(false);
	useEffect(() => {
		const node = dialog.current;
		node?.toggleAttribute("data-gutter", window.innerWidth > document.documentElement.clientWidth);
		node?.showModal();
		return () => node?.close();
	}, []);
	return (
		<dialog
			className="dd-drill-drawer"
			ref={dialog}
			aria-label={props.title}
			onKeyDown={(event) => {
				event.stopPropagation();
			}}
			onCancel={(event) => {
				event.preventDefault();
				props.close();
			}}
			onPointerDown={(event) => {
				pressedOutside.current = event.target === event.currentTarget;
			}}
			onPointerUp={(event) => {
				if (pressedOutside.current && event.target === event.currentTarget) props.close();
			}}
		>
			<InDrillDrawer.Provider value={true}>{props.children}</InDrillDrawer.Provider>
		</dialog>
	);
}
