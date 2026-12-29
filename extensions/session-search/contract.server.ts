import { sessionSearch as plugin } from "./plugin.ts";
import type { Found, Question } from "./src/search.ts";

export type FindByMeaning = (question: Question) => Promise<readonly Found[]>;

/** Another plugin's search by meaning, which this one combines with its own by words. */
export const ByMeaning = plugin.registry<FindByMeaning, FindByMeaning | undefined>("by-meaning", { version: 1 });
