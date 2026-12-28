# Frontend review: architecture, framework, UI kit, settings controls

*19 November 2026. Three independent opinions compared. Translated from Russian; the two full reports
it links to are in Russian.*

Three reviewers got the same brief and worked read-only, changing nothing in the code.

| Reviewer | How it worked | Full report |
|---|---|---|
| Claude Opus 5.5 | Read the sources and measured the built `dist/` | this document |
| Codex, GPT-6.2 Astra, effort medium | `codex exec`, read-only sandbox, with a screenshot of the settings | [2026-11-19-codex-gpt-6.2-astra-medium.md](2026-11-19-codex-gpt-6.2-astra-medium.md) |
| Antigravity, Gemini 4 Neon High | `agy --mode plan --sandbox` | [2026-11-19-antigravity-gemini-4-neon-high.md](2026-11-19-antigravity-gemini-4-neon-high.md) |

The questions:
1. How sound are the architecture and the structure of the project?
2. Does it need a light framework instead of plain TypeScript?
3. Is `@ui-sdk/web` justified?
4. Why do the settings controls look inconsistent?

## Summary

**All three say the same on three questions out of four.** They differ only in how far to move away
from `@ui-sdk/web`.

| Question | Claude | Codex | Antigravity |
|---|---|---|---|
| Architecture | Strong, change selectively | Strong, change selectively | "Above average", change selectively |
| Framework | Not needed | Not needed; if search grows, one Svelte island is worth a try | Not needed; later, perhaps Preact for the palette and search |
| `@ui-sdk/web` | Remove in stages: tooltip and segmented first, then decide from a prototype | Keep dialog and command, replace tooltip and segmented | Remove completely, replace with own native components |
| Inconsistent settings | No tokens for control geometry; the SDK is not the cause | Same | Same, and too many things are painted gold |

**My recommendation:**
- Do not introduce a framework.
- Move the settings to shared control tokens and native radio buttons.
- Remove the tooltip SDK that now loads on every page.
- Replace dialog and drawer with the native `<dialog>`, if a prototype meets the criteria in section 3.
- Touch the palette last. Remove `@ui-sdk` only after the palette has moved and the e2e tests pass.

## The numbers (measured on the built `dist/`)

Codex measured the same way and got the same values: the static import graph from the HTML entry
points, gzip.

| What | gzip |
|---|---:|
| Start-up JS of the timeline `/` | **21.9 KB** |
| Start-up JS of the photo page | **27.6 KB** |
| Start-up JS of the map, with Leaflet | 63.2 KB |
| Tooltip from `@ui-sdk`, loaded at idle **on every page** | **+40.5 KB** |
| First opening of the settings, desktop / phone, with a cold SDK | +48 / +63 KB |
| First opening of the palette with a cold SDK | +64 KB |
| All chunks related to `@ui-sdk` together | ≈80 KB |

The client code in `src/scripts` is 44 files and 3,799 lines. DOM wiring (`querySelector*`,
`getElementById`, `addEventListener`) accounts for 128 calls, about 11% of the lines.

Antigravity estimated the SDK's weight from the unminified sources in `node_modules`: "~35–45 KB" for
the tooltip. That agrees with the measurement above.

## 1. Architecture and folder structure

**Strengths.** All three noted the same ones:
- ESLint checks the layers `lib`, `lib/build`, `scripts` and `pipeline`.
- Settings, keyboard shortcuts and the media spec each have one source of truth, checked by drift tests.
- Private data passes through one point, the audience filter.
- The first 60 photos arrive as finished HTML; the rest of the timeline loads from compact tuples.
- The back/forward cache and working without JS are taken into account.

This foundation should not be broken.

**Problems all three agree on:**

1. **The shared entry point carries too much.** All of this loads on every page:
   - `app.ts` statically imports `grid-gestures` and `grid-scrub`;
   - `grid-scrub` puts pointer handlers on `document`;
   - `initRail()` loads the tooltip.

   The photo, map and login pages have no grid, and on a phone the rail is hidden by styles. Codex
   checked this in `initRail()`: the function only looks for `.rail` in the DOM. Antigravity wrote
   "every *desktop* page", which is inaccurate: the tooltip loads on phones too.
2. **The settings are rendered twice on every page.** `settings-panel.astro` outputs `SettingsContent`
   once for the dialog and once for the mobile sheet. That is about 6.8 + 6.0 KB of HTML before
   compression (measured by Codex), doubled ids and doubled `[data-preference]` bindings.
3. **`src/styles` has no layer of primitives.** There are separate mixins (`text-button`, `icon-button`,
   `kbd`), but no tokens for the radius and height of controls and no button variants. See section 4.

**Suggestions from Antigravity only.** Reasonable, but secondary:
- Move the `localStorage` keys to `src/lib/storage-keys.ts`, so that `sign-out.ts` stops pulling in
  `recents`, `trail` and `search/query`.
- Split `src/i18n/en.ts` into exports by section. Antigravity assumes that Rollup does not drop unused
  branches of a nested object. This is **not verified**; look at the chunks first.
- Collect the `/data/*.json` paths in one module.
- It admitted that splitting by layer spreads the palette over four folders, "tolerable for now".

**Found by me only:** [architecture.md](../architecture.md) is out of date. "Deliberate non-goals" still
says "Video is … the UI does not show it yet".

**The folder tree does not need rebuilding.** Codex and I agree that layer boundaries matter more than a
symmetrical tree. Split modules for a concrete task when it appears. For example, separate the display of
search from its URL and data loading if search grows.

## 2. Plain TypeScript or a framework

**The verdict is unanimous: stay with Astro and plain TypeScript.**

Why:
- Most of the client code is imperative work with browser APIs: zoom, gestures, swipes, Leaflet, a
  streaming ZIP, video, view transitions. A framework does not shorten it. Antigravity put it at about
  58% of `src/scripts`.
- The photo page and the first 60 photos of the timeline are static HTML. As an island, their data would
  be duplicated in props on every page, and the one renderer `lib/grid/markup.ts` would no longer be
  shared by server and client.
- A framework brings a second template system and a second way of styling. It would have to be fitted into
  `stylelint` and `check:dead`, and made to respect the back/forward cache.

**Where a framework would really save code.** The reviewers' estimates differ a lot:

| Place | Codex | Antigravity |
|---|---:|---:|
| `overlays/palette.ts` | 30–65 lines | 150–200 lines |
| `search.ts` | 25–50 | 50–70 |
| `preferences/controls.ts` and its wiring | 15–35 | 60–90 |
| **Total** | **≈70–150** | **≈300–420** |

Even the upper estimate is less than 10% of the client code. The price is 3–15 KB of runtime on the
island plus a second rendering model. Part of the saving in `controls.ts` is available without a
framework, by moving to native radio buttons (section 3).

**When to come back to this question.** If search or the palette become complex forms, with date filters,
multi-select or tag editing, prototype **one** island, on `/search/` only. Codex suggests Svelte,
Antigravity suggests Preact with `client:only`. Measure the gzip size of the route and the time to the
first working filter. `search.ts` has 150 lines now, so there is no reason yet.

## 3. `@ui-sdk/web` (0.1.0-beta.5)

**Facts everyone agrees on:**
- It is a headless library. It has no say in appearance, so it has nothing to do with the inconsistent
  settings.
- It is used for five widgets: dialog, drawer, command, segmented-control, tooltip.
- It is a beta. The fallback is already written down in [architecture.md](../architecture.md): native
  `<dialog>` and `popover`.
- The code already works around its API:
  - `Reflect.get(command, "api")` and a double `setValue` through `requestAnimationFrame` in `palette.ts`;
  - `Reflect.set(element, "open", …)` in `bind-dialog.ts`;
  - `default-value` and `value` at the same time in `controls.ts`.
- The rail already does without it: its grid size control is ordinary `<button aria-pressed>`.

**Widget by widget:**

| Widget | Codex | Antigravity | My position |
|---|---|---|---|
| tooltip | Replace, or load only on hover and focus | Replace with one `popover="manual"`, about 50 lines | **Replace first.** The biggest gain, 40 KB on every page, at the lowest risk |
| segmented-control | Replace with native radio | Replace with native radio | **Replace.** The browser gives arrow keys, one Tab stop and `:checked` without waiting for an upgrade |
| dialog | Keep: focus and Escape are already debugged | Replace with native `<dialog>` and `showModal()` | **Prototype it.** `<dialog>` has the top layer, Escape, inert and the return of focus built in |
| drawer | Candidate for a responsive `<dialog>` | Replace, swipe down in about 40 lines | **Together with dialog.** That also gives one container instead of two copies of the settings |
| command | Keep, isolate the adapter | Own combobox and listbox, 90–120 lines | **Last, and carefully.** 90–120 lines seems optimistic to me: it needs `aria-activedescendant`, groups, hover, opening in a new tab, `visualViewport` |

**Acceptance criteria for the `<dialog>` prototype.** Codex and I agree:
- the HTML holds one copy of the settings;
- the sheet on a phone closes and scrolls as it does now;
- focus returns to the button that opened the dialog;
- the e2e tests pass, including the WebKit smoke run;
- the first opening loads clearly less JS.

**Alternative libraries.** All three agree that another component set is not worth it for this screen:
- **Shoelace / Web Awesome.** Shadow DOM, Lit and a visual language of their own, which would again have
  to be fitted to Dosis, Nunito and the gold accent.
- **Radix, Base UI, Melt.** Require React or Svelte. Base UI is already rejected in architecture.md.
- **Ark / Zag.** Needs a framework, or hand-written wiring without one.
- **Open Props.** Only tokens, and `tokens.scss` already has its own. About 10 geometry tokens are missing.

## 4. Why the settings controls look different

The SDK is not to blame: the segmented control is styled by our SCSS too. I checked each cause below in
the code.

| Element in the screenshot | Source | Height | Radius | Type |
|---|---|---:|---:|---|
| Dialog panel | `styles/overlay.scss` | — | 8 px | — |
| SYSTEM / LIGHT / DARK, FULL / COMPACT | `settings/text-segmented-control.astro` | 44 | **10** (more than the panel itself) | Dosis 1rem, uppercase, 0.04em |
| Spacing slider | `settings/spacing-control.astro` | 20 (hit area 44) | 50% | the thumb has a 2 px outline in the text colour, the "heaviest" element |
| Switches | `settings-content.astro` | 24 (hit area 44) | 12 | — |
| `?` | `styles/kbd.scss` | ~26 | 4 | Dosis 0.875rem |
| SIGN OUT | `settings-content.astro` and `styles/text-button.scss` | 40 | **0** | Dosis **1rem** (0.875rem intended), 0.06em |

**Root causes:**
1. **`tokens.scss` has neither `--radius-*` nor `--control-height`.** All three came to this conclusion.
   `src` has 13–14 different `border-radius` values, six of them in one dialog: 0, 4, 8, 10, 12 px and 50%.
2. **Everything is filled with gold:** the selected segment, the slider thumb, a switch that is on, the
   sign-out button. As a result the secondary action "Sign out" draws more attention than the selected
   values. Antigravity points out that this contradicts the project's own rule in
   [ui-spec.md](../ui-spec.md): "The brand (gold, …, Dosis…) lives in the navigation only".
3. **Two CSS bugs, both confirmed:**
   - `.sign-out`: `font-size: 0.875rem` comes **before** `@include text-button.text-button`, and the mixin
     overwrites it with `1rem`. Found by Codex and Antigravity.
   - The switch: a 52 px track, an 18 px knob with a 3 px inset, `translate: 24px`. When it is on, 7 px
     remain on the right against 3 px on the left, and the screenshot shows the knob off centre. Found by
     Antigravity only.
4. **The whole "Keyboard shortcuts" row is clickable but does not look it.** So the small `<kbd>?</kbd>` on
   the right looks like a crooked button. Antigravity suggests a chevron; Codex suggests keeping `<kbd>`
   small and highlighting the whole row on hover.

**How to fix it.** There is almost no disagreement:
- Add tokens to `tokens.scss`:
  - radii `--radius-sm` 4, `--radius-md` 6–8, `--radius-lg` 10, `--radius-pill`;
  - the control height `--control-height`: 36 px on the desktop (Antigravity) or 44 px everywhere (Codex).
- Give all controls of the dialog one height, one radius (smaller than the panel's), a 1 px border and one
  `focus-visible` style.
- Make Sign out a **secondary, outlined** button of the same height and radius. The `POST /logout` form stays.
- Keep gold for the selected value only.
- Remove the slider thumb's 2 px outline, so it looks like the switch's knob.
- Correct the switch's travel: track 44×24 and `translate: 20px`, or track 52 and `translate: 28px`.
- Write the rules down in `docs/ui-spec.md`.

**Decisions for the owner:**

1. **The type of segments and buttons in the settings.** Codex and Antigravity both suggest Nunito semibold
   in sentence case: "System / Light / Dark", "Sign out". Dosis uppercase then stays for section headings and
   navigation, as ui-spec says. The other option is to keep Dosis with one size and tracking.
2. **The style of the selected segment.** The gold fill can stay. Antigravity offers a macOS-like variant: a
   neutral track and a raised light plate, with gold only as a thin accent.
3. **The height of controls:** 36 px on the desktop and 44 on the phone, or 44 everywhere.

## The combined plan

The order puts first what fixes a visible problem or gives a measurable gain at the lowest risk.

| # | Step | Effect | Estimate |
|---:|---|---|---|
| 1 | Control tokens and consistent settings: Sign out, switch, slider, type, the shortcuts row. Write them into ui-spec | Removes the inconsistency in the screenshot and two bugs | 0.5–1 day |
| 2 | The rail's tooltip: own `popover`, or load only on hover and focus of a visible rail | −40 KB gzip on every page, phones included | 2–4 hours |
| 3 | Segmented-control → native radio. The two copies need different `name`s while both exist. Move the e2e tests to roles | Simpler `controls.ts`, −5.8 KB at the first opening of the settings | 0.5–1 day |
| 4 | Narrow `app.ts`: `grid-gestures` and `grid-scrub` only on pages with a grid, `initRail` only where there is a rail | Less start-up JS on the photo, map and login pages | 0.5 day |
| 5 | Prototype the native `<dialog>` instead of `ui-dialog` and `ui-drawer`, with one copy of the settings. Keep it only if it meets the criteria in section 3 | −12 KB of HTML per page, less JS at the first opening | 1–2 days |
| 6 | The palette on an own combobox, then remove `@ui-sdk/*` from `package.json` | No beta among the dependencies, no workarounds through `Reflect` | 1–1.5 days, the riskiest step |
| 7 | Small things: storage keys in their own module, check tree shaking of `en.ts`, the `/data/*.json` paths in one module, fix the outdated line in architecture.md | A cleaner dependency graph and documentation | 0.5 day |

Steps 1–4 are independent and useful whatever is decided about the SDK. Steps 5–6 are a gradual move away
from `@ui-sdk/web`. It is possible to stop after any of them.

## How the reviewers compared

- **Codex** was the most careful with numbers: it measured the built chunks and the cost of first opening
  each overlay. It was more accurate about the tooltip loading on phones, and more cautious in its advice:
  keep dialog and command.
- **Antigravity** gave the most concrete fixes: the switch's travel, the ui-spec rule about the gold accent,
  the analysis of `en.ts` and the storage keys. Its advice was more radical: remove the SDK completely. Some
  of its numbers are estimates from sources, not from the build. One inaccuracy: the tooltip does not load
  only on the desktop.
- **Claude** (me): my measurements matched Codex's. I also found the outdated line in architecture.md. I
  checked in the code both findings that only one reviewer made (the switch's travel and the tooltip on
  phones). One thing stayed unconfirmed: the assumption about `en.ts`.
