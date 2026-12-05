import { fireEvent } from "@testing-library/react";

const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];

/** Opens a choice menu from its button and picks the choice with this id, as a person does. */
export function choose(button: HTMLElement, id: string) {
	fireEvent.click(button);
	const item = items().find((entry) => entry.dataset["value"] === id);
	if (item === undefined) throw new Error(`The menu has no choice "${id}".`);
	fireEvent.click(item);
}

/** What a choice menu offers, in order, read from the open menu and then closed again. */
export function choicesOf(button: HTMLElement): string[] {
	fireEvent.click(button);
	const texts = items().map((entry) => entry.textContent);
	fireEvent.click(button);
	return texts;
}
