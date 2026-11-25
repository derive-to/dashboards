/**
 * A phone-sized screen, where the drill is a page of its own. The theme asks the same question
 * of the same width (`theme.css`, `max-width: 640px`), and this asks it the way a stylesheet
 * does, of the window with its scrollbar, so the two never disagree about one window.
 */
const PHONE = "(max-width: 640px)";

/** Whether the screen is a phone's. Not one where nothing can say (a server, a test with no media). */
export const onPhone = () =>
	typeof globalThis.matchMedia === "function" && globalThis.matchMedia(PHONE).matches;
