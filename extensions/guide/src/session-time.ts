/** The computer that Pi runs on can have another time than the one with the page. */
const CLOCKS_DIFFER_MS = 5 * 60_000;

/** Whether a session was made after `at`: the first 48 bits of its id (a UUID version 7) are the time it was made. */
export const madeAfter = (session: string, at: number) => Number.parseInt(session.replaceAll("-", "").slice(0, 12), 16) >= at - CLOCKS_DIFFER_MS;
