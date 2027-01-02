// Fits a drawing's page to the place it gets in Pi. It relies on the class names of Projections, so look at a comparison
// after moving to a newer one.

/** A card in the chat grows by as much, so that the drawing keeps its size. */
const DETAILS = "15rem";

/**
 * From 552px on, the title stands in the page's own bar, and this keeps room for it beside the buttons of a comparison.
 * They fold into one menu there. `projections.module.css` has the same numbers.
 */
const FITTED = `<style>
.ph .ph-toolbar { border-color: transparent !important; background: none !important; }
.ph [data-slot="alert"] { border: 0; background: none; }
@media (width >= 552px) {
  .ph[data-mode="comparison"] .ph-toolbar-row { padding-inline-start: calc(100% - 270px); }
}

/* What someone clicked, under the drawing or, with room, beside it. Projections lays it over the drawing. */
.ph .ph-detail-card {
  position: static !important;
  flex: 0 0 ${DETAILS};
  order: 1;
  align-content: start;
  width: auto !important;
  max-width: none !important;
  max-height: none !important;
  border-width: 1px 0 0 !important;
  border-radius: 0 !important;
  background: none !important;
  box-shadow: none !important;
}
.ph .ph-workspace { gap: 0 !important; }
.ph .ph-detail-card section { border: 0 !important; }
.ph .ph-detail-card .ph-fields { margin: 0; border: 0; border-radius: 0; background: none; }
.ph .ph-detail-card .ph-fields * { overflow-wrap: anywhere; white-space: normal; }
@media (552px <= width < 900px) {
  .ph .ph-detail-card { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
  .ph .ph-detail-card > :first-child { grid-column: 1 / -1; }
}
@media (width >= 900px) {
  .ph .ph-workspace { flex-direction: row !important; }
  .ph .ph-detail-card { flex-basis: 320px; border-width: 0 0 0 1px !important; }
}
</style>`;
const WITHOUT_NOTES = '<style>[data-slot="alert"]:has(.ph-notices) { display: none; }</style>';

/** What to add to a page, given the notes of Projections about it. A tip for its command line is no note for the reader. */
export const additions = (notes: readonly string[] = []): string =>
  notes.every((note) => note.includes("isn't adopted here")) ? FITTED + WITHOUT_NOTES : FITTED;
