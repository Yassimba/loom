/** The classes that hold, as one `className`. */
export const cn = (...classes: readonly (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
