import { replaceControlCharacters, stripTerminalSequences } from '@earendil-works/pi-tui';

/** One line that is safe to print: no control characters or text-direction overrides. */
export function line(text: string) {
  return replaceControlCharacters(text.replace(/[\u202a-\u202e\u2066-\u2069]/g, ''));
}

/** Why something failed, in words to show the person. */
export function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** A copy of tool data whose strings are safe to print, with line breaks and indentation kept. */
export function clean<T>(value: T): T;
export function clean(value: unknown): unknown {
  if (typeof value === 'string')
    return stripTerminalSequences(value).replace(/\t/g, '   ').split(/\r?\n/).map(line).join('\n');
  if (Array.isArray(value)) return value.map((item) => clean(item));
  // An image's data is not text, and there is a lot of it.
  if (value && typeof value === 'object' && 'type' in value && value.type === 'image') return value;
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [line(key), clean(item)]));
  return value;
}
