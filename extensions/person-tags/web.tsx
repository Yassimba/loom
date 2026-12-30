import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { PersonIcon, pageHold, requestForm } from "@earendil-works/pi-roam/v1/web";
import { Tagged, TaggedElsewhere } from "./contract.ts";
import { FollowTags } from "./follow.ts";
import { TagForm } from "./form.tsx";
import { TagMarks } from "./marks.tsx";
import { messages } from "./messages.ts";
import { taggedSessionPage } from "./pick.tsx";

// How a tag shows in the Inbox, in the sidebar and in the `@` list.
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  requestForm(self, Tagged, (props) => <TagForm {...props} session={sessionOf(props.workspace)} />, { icon: PersonIcon });
  requestForm(self, TaggedElsewhere, (props) => <TagForm {...props} session={props.input.session} />, { icon: PersonIcon });
  pageHold(self, FollowTags);
  pageHold(self, TagMarks);
  taggedSessionPage(self);
});
