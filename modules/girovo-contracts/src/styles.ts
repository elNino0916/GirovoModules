// The module's own additions to the kit, for the view and for its dialogs.
// Colours only through Girovo's custom properties. From 768 px a row has
// its columns and its menu ("ct-wide"); below it has neither ("ct-narrow").
// No height is measured against the frame: in a dialog the frame is as tall
// as its drawing until Girovo caps it, and then scrolls with its buttons in sight.

export const STYLES = `
.ct-page { padding-top: 12px; }
.ct-page > * + * { margin-top: 36px; }
@media (max-width: 767.98px) { .ct-wide { display: none !important; } }
@media (min-width: 768px) { .ct-narrow { display: none !important; } }
@media (max-width: 639.98px) { .ct-sm { display: none !important; } }
@media (min-width: 640px) { .ct-sm-not { display: none !important; } }

.ct-amount { font-variant-numeric: tabular-nums lining-nums; white-space: nowrap; }
.ct-credit { color: var(--green); }
.ct-prefix { font-size: 14px; line-height: 20px; font-weight: 400; color: var(--ink-3); }
.ct-status { font-size: 14px; line-height: 20px; color: var(--ink-3); }
.ct-note { margin-top: 4px; font-size: 13px; line-height: 18px; color: var(--ink-3); }

.ct-figures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 32px; margin: 0 0 16px; }
.ct-figure { min-width: 0; }
.ct-figure--wide { grid-column: span 2; }
@media (min-width: 880px) {
  .ct-figures { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ct-figures--split { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ct-figure--wide { grid-column: auto; }
}
.ct-figure dt { font-size: 14px; line-height: 20px; font-weight: 500; color: var(--ink-2); }
.ct-figure-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 6px; margin-top: 4px; font-size: 24px; line-height: 32px; font-weight: 500; color: var(--headline); }
.ct-figure-none { font-size: 16px; line-height: 24px; color: var(--ink-3); }
.ct-figure-sub { margin-top: 4px; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-basis { font-size: 13px; line-height: 18px; color: var(--ink-3); font-variant-numeric: tabular-nums lining-nums; }

.ct-accounts { margin-top: 8px; }
.ct-accounts h4 { font-size: 14px; line-height: 20px; font-weight: 500; color: var(--ink-2); }
.ct-account { display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; min-height: 36px; padding: 4px 0; font-size: 14px; line-height: 20px; }
.ct-account-name { min-width: 0; font-weight: 500; color: var(--ink); }
.ct-account-info { flex: 1 1 0; min-width: 0; color: var(--ink-3); font-variant-numeric: tabular-nums lining-nums; }
.ct-account .g-button { margin: 0 -12px 0 auto; }
@media (max-width: 639.98px) { .ct-account-info { order: 3; flex: 0 0 100%; } }
.ct-failed-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.ct-notice { margin-top: 12px; font-size: 14px; line-height: 20px; color: var(--ink-2); }
.ct-notice-load { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 10px; font-size: 13px; line-height: 18px; color: var(--ink-3); }

.ct-empty { display: flex; flex-direction: column; align-items: center; padding: 40px 24px; text-align: center; }
.ct-empty-title { font-size: 18px; line-height: 24px; font-weight: 500; color: var(--headline); }
.ct-empty-text { max-width: 46ch; margin-top: 6px; font-size: 14px; line-height: 20px; color: var(--ink-2); }
.ct-empty-action { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 16px; }

.ct-cols { padding: 0 40px 4px 0; font-size: 13px; line-height: 18px; font-weight: 500; color: var(--ink-3); }
.ct-right { text-align: right; }
@media (min-width: 768px) {
  .ct-cols, .ct-rowbtn { display: grid; grid-template-columns: minmax(0, 1fr) 12rem 8.5rem 7.5rem; align-items: center; gap: 16px; }
}
.ct-line { display: flex; align-items: flex-start; transition: background-color 150ms; }
.ct-line:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
@media (min-width: 768px) { .ct-line { align-items: center; } }
.ct-rowbtn { flex: 1 1 0; min-width: 0; width: 100%; padding: 12px 0; border: 0; background: transparent; text-align: left; cursor: pointer; }
.ct-rowbtn:focus-visible { outline: 0; box-shadow: inset 0 0 0 2px var(--focus, var(--accent)); }
.ct-who { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
@media (min-width: 768px) { .ct-who { align-items: center; } }
.ct-who > .g-chev { align-self: center; }
.ct-main { flex: 1 1 0; min-width: 0; }
.ct-nameline { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; min-width: 0; }
.ct-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; line-height: 24px; font-weight: 500; color: var(--ink); }
.ct-figure-row { font-size: 16px; line-height: 24px; font-weight: 500; color: var(--ink); }
.ct-sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 20px; color: var(--ink-3); }
.ct-due { display: block; margin-top: 2px; font-size: 14px; line-height: 20px; color: var(--ink-2); }
.ct-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.ct-col-top { display: block; font-size: 14px; line-height: 20px; color: var(--ink); font-variant-numeric: tabular-nums lining-nums; }
.ct-col-top > .g-symbol { margin-right: 4px; font-size: 14px; vertical-align: -2px; color: var(--ink-3); }
.ct-col-sub { display: block; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-year { font-size: 16px; line-height: 24px; color: var(--ink); }

.ct-detail { padding-top: 12px; padding-bottom: 16px; background: var(--inset); }
@media (min-width: 768px) { .ct-detail { padding-left: calc(var(--g-inset, 20px) + 52px); } }
.ct-detail-line { font-size: 14px; line-height: 20px; color: var(--ink-2); }
.ct-ids { display: flex; flex-wrap: wrap; gap: 4px 24px; margin-top: 6px; font-size: 14px; line-height: 20px; }
.ct-ids > div { display: flex; gap: 6px; min-width: 0; }
.ct-ids dt { flex: none; color: var(--ink-3); }
.ct-ids dd { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace; font-size: 13px; }
.ct-bookings { display: grid; gap: 0 32px; max-width: 40rem; margin-top: 8px; }
@media (min-width: 640px) { .ct-bookings { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ct-bookings > li { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 14px; line-height: 20px; }
.ct-bookings-day { color: var(--ink-2); font-variant-numeric: tabular-nums lining-nums; }
.ct-bookings-what { display: inline-flex; align-items: center; gap: 8px; }
.ct-bookings-cat { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-bookings-cat > .g-symbol { font-size: 14px; }
.ct-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }

.ct-entry { display: block; min-width: 0; flex: 1 1 0; }
.ct-entry-title { display: block; font-size: 16px; line-height: 24px; font-weight: 500; color: var(--ink); }
.ct-entry-sub { display: block; font-size: 14px; line-height: 20px; color: var(--ink-2); }
.ct-disclosure + .ct-disclosure { border-top: 1px solid var(--line); }
.ct-disclosure-note { font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-disclosure-hint { padding: 4px 0; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-hidden { display: flex; align-items: center; gap: 12px; padding: 10px 0; }
.ct-hidden-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 20px; font-weight: 500; color: var(--ink); }
.ct-hidden .g-button { margin-right: -12px; }
@media (max-width: 639.98px) { .ct-hidden .g-button > .g-symbol { display: none; } }

.ct-hint { margin-top: 4px; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.ct-hint--error { font-weight: 500; color: var(--red); }
.ct-two { display: grid; gap: 0 16px; }
@media (min-width: 560px) { .ct-two { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ct-lead { margin-bottom: 8px; font-size: 14px; line-height: 20px; font-weight: 500; color: var(--ink-2); }
.ct-letter { max-height: 22rem; overflow: auto; padding: 12px 16px; border-radius: 12px; background: var(--inset); font-size: 14px; line-height: 22px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink); }
.ct-gap { padding: 0 2px; border-radius: 4px; background: var(--accent-soft); color: var(--accent); }
.ct-picks { margin: 12px -8px 0; }
.ct-pick { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 8px; border: 0; border-radius: 12px; background: transparent; text-align: left; cursor: pointer; transition: background-color 150ms; }
.ct-pick:hover { background: var(--inset); }
.ct-pick:focus-visible { outline: 0; box-shadow: inset 0 0 0 2px var(--focus, var(--accent)); }
.ct-pick-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; line-height: 24px; color: var(--ink); }
.ct-pick-day { display: block; font-size: 14px; line-height: 20px; color: var(--ink-2); font-variant-numeric: tabular-nums lining-nums; }
.ct-pick-amount { flex: none; font-size: 16px; line-height: 24px; font-weight: 500; }
.ct-plate { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 20px; padding: 12px 16px; border-radius: 12px; background: var(--inset); }
.ct-first { margin-right: auto; }
@media (max-width: 480px) { .ct-first { margin-right: 0; } }
`;
