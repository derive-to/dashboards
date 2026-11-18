/** A standalone chart received an input it cannot represent, with the field the caller can fix. */
export class ChartInputError extends TypeError {
	readonly field: string;

	constructor(field: string, message: string) {
		super(`${field}: ${message}`);
		this.name = "ChartInputError";
		this.field = field;
	}
}
