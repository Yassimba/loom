import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";

/** Pi's figures below the message box, with the budget as the size of the context. */
export const BudgetFigures = plugin("yassimba.autocompact").component<{ figures: ReactNode }>("budget-figures");
