// What an agent can put in a card to show code. It names a place, never the code: the card reads that itself.
import { described, int, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { defineComponent } from "../genui/contract.ts";

const Path = str({ min: 1, max: 4096 });
const Line = int({ min: 1, max: 10_000_000 });

export const FileView = defineComponent({
  name: "FileView",
  description: "How code looks now: a file, or only the lines that matter",
  parameters: obj({ path: Path, from: opt(described(Line, "first line")), to: opt(described(Line, "last line")) }),
});

export const Diff = defineComponent({
  name: "Diff",
  description: "How one file changed",
  parameters: obj({
    path: Path,
    commit: opt(described(str({ min: 4, max: 64 }), "hash of a commit. Without it: what is not committed, else the whole branch")),
  }),
});

/** In the instructions of every chat. */
export const GUIDANCE =
  "Asked how code looks or works→FileView at the lines you found. Asked what changed→Diff. They read the code themselves, so never copy it into your answer or another part. Look up path and lines first, and show one function or block, not a whole file. Say in text what to notice.";
