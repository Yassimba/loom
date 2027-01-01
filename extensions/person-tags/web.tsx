import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { PersonIcon, pageHold, requestForm } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Tagged, TaggedElsewhere } from "./contract.ts";
import { FollowTags } from "./follow.ts";
import { TagForm } from "./form.tsx";
import { TagMarks } from "./marks.tsx";
import { messages } from "./messages.ts";
import { notificationPage } from "./notifications/web.tsx";
import { taggedSessionPage } from "./pick.tsx";
import { personTags } from "./plugin.ts";
import { TypedMentions } from "./typed-mentions.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  requestForm(self, Tagged, (props) => <TagForm {...props} session={sessionOf(props.workspace)} />, { icon: PersonIcon });
  requestForm(self, TaggedElsewhere, (props) => <TagForm {...props} session={props.input.session} />, { icon: PersonIcon });
  pageHold(self, FollowTags);
  pageHold(self, TagMarks);
  taggedSessionPage(self);
  composerPart(self, { slot: "controls", part: personTags.id("typed-mentions"), component: TypedMentions });
  notificationPage(self);
});
