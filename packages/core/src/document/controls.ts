import { type Outcome, ok, refuse } from "./outcome";
import type { CommandBody, Doc } from "./types";

type ControlCommand = Extract<CommandBody, { type: `control.${string}` }>;

const unknown = (id: string) => refuse("CONTROL_UNKNOWN", `There is no control "${id}".`);

function addControl(doc: Doc, c: Extract<ControlCommand, { type: "control.add" }>): Outcome {
	if (doc.controls.some((control) => control.id === c.control.id)) {
		return refuse("CONTROL_EXISTS", `There is already a control "${c.control.id}".`);
	}
	return ok({ ...doc, controls: [...doc.controls, c.control] });
}

function moveControl(doc: Doc, c: Extract<ControlCommand, { type: "control.move" }>): Outcome {
	const control = doc.controls.find(({ id }) => id === c.id);
	if (control === undefined) return unknown(c.id);
	const rest = doc.controls.filter(({ id }) => id !== c.id);
	const to = Math.min(Math.max(Math.trunc(c.to), 0), rest.length);
	return ok({ ...doc, controls: [...rest.slice(0, to), control, ...rest.slice(to)] });
}

/** Applies one control command. Pure, like every command. */
export function reduceControl(doc: Doc, command: ControlCommand): Outcome {
	if (command.type === "control.add") return addControl(doc, command);
	if (command.type === "control.move") return moveControl(doc, command);
	const id = command.type === "control.update" ? command.control.id : command.id;
	if (!doc.controls.some((control) => control.id === id)) return unknown(id);
	const controls = doc.controls.flatMap((control) =>
		control.id === id ? (command.type === "control.update" ? [command.control] : []) : [control],
	);
	return ok({ ...doc, controls });
}

export const isControlCommand = (c: CommandBody): c is ControlCommand =>
	c.type.startsWith("control.");
