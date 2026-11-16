# UI specification — shell, timeline, photo page

Stage 2 of [architecture.md](architecture.md#delivery-stages). Sources: Figma "Design" page
(visual style), wireframes in [wireframes/](wireframes/) (structure), paulbu.com (brand),
Samsung Gallery and photos.sambecker.com (minimalism). UI language: English; every string
comes from `src/i18n/en.ts`.

## Principles

- Photos are the interface. No cards, shadows, glass panels or decorative borders around
  content. The brand (gold `--color-accent`, pinstripes, Dosis, skewed parallelogram) lives
  in the navigation only.
- State that changes layout is stored on `<html>` as data attributes and applied by CSS:
  `data-color-scheme`, `data-grid-scale` (`small` | `medium` | `large`),
  `data-date-grouping` (`on` | `off`), `data-info-panel` (`open` | `closed`).
  An inline head script restores them before first paint (no flash); controls only flip the
  attribute and persist it. Theme is persisted in the `color-scheme` cookie (shared with
  paulbu.com), the rest in `localStorage` (`pc:grid-scale`, `pc:date-grouping`,
  `pc:info-panel`). Defaults: system theme, `medium`, grouping `on`, info panel `closed`.
- Works without JavaScript for reading: pages are static HTML with real links.
- Accessibility: WCAG A at least — landmarks, visible focus (2 px accent outline),
  keyboard access to every control, `alt` on every image, hit targets ≥ 44 px on touch.
- Breakpoints (from `variables.scss`): mobile < 769 px, tablet 769–1215 px, desktop ≥ 1216 px.

## Shell

**Navigation rail** (tablet and desktop) — fixed to the left edge, full height, subtle
diagonal pinstripe background as on paulbu.com / the Figma header.

- Desktop: 168 px wide, icon with the label to its right. Tablet: 80 px wide, label under
  the icon.
- Three vertical groups, as in the wireframe: top (reserved for Search), middle (sections),
  bottom (view controls). Only destinations that exist are rendered: today the middle group
  is just **Timeline**; Albums and Stories are added by their stages.
- Item: line icon (24 px, 2 px stroke, `currentColor`) + label in Dosis 600, uppercase,
  slight letter-spacing. Active item: gold skewed parallelogram behind it, text near-black in
  both themes (as the active tab in Figma). Hover: accent underline that grows; no movement.

**Bottom bar** (mobile) — fixed, 56 px + safe-area inset, opaque page background with a
hairline top border. Items: Timeline, Settings. Settings opens a sheet with the view controls.

**View controls** (rail bottom group; settings sheet on mobile):

- **Grid scale** — three-option radio group using the Figma "Mode Selectors" icons (rounded
  square: empty = Large, split in two = Medium, mosaic = Small); the selected one is filled
  gold. Shown only on pages that have a grid.
- **Date grouping** — toggle button.
- **Theme** — toggle between light and dark (sun / moon icon and the word "Light" / "Dark").

## Timeline (`/`)

- Content column: left offset = rail width, max-width 1400 px, padding 24 px (8 px mobile).
- Photos newest first. With grouping on, one section per month: heading
  ("September 2026", Dosis 600, 1.25 rem, uppercase) followed by its grid. With grouping
  off the headings disappear and the grid is continuous.
- **Grid: justified rows in pure CSS.** Flex-wrap container; each item
  `flex: <ar> 1 calc(<ar> * var(--row-h))` with `--ar` set inline, so all photos in a row
  share one height and nothing is cropped; a growing `::after` keeps the last row from
  stretching. Square corners. No hover zoom or overlay.
  - The row height is derived from the grid's own width (container query units), so a
    target number **N of 3:2 landscape photos** always fits in a row:
    `--row-h: calc((100cqw - (N - 1) * gap) / (N * 1.5) * 0.98)`. A fixed pixel height
    does not work: when only one photo fits, it stretches to the full width.
  - Small: N = 6 desktop, 4 tablet, 3 mobile; gap 8 px (mobile 4 px).
  - Medium: N = 3 desktop, 2 tablet, 2 mobile; gap 16 px (mobile 4 px).
  - Large: one photo per row, centred, width `min(100%, 85dvh * ar)`, gap 24 px.
  - Rows still differ in height (portrait photos, uneven fill); that is inherent to a
    CSS-only justified layout and accepted.
- Item: `<a href="/photo/<id>/">` containing one `<img>` with real `width`/`height`,
  `srcset` of the 400 / 800 / 1600 variants (true pixel widths), `sizes` matched to the
  current scale, `loading="lazy"` (first row eager, high fetch priority), background colour =
  the photo's average colour derived from its ThumbHash at build time.
- **Progressive loading.** The HTML contains the newest 60 photos. The rest come from static
  per-year JSON files (`/data/timeline/<year>.json`, compact tuples) fetched as the visitor
  approaches the end, and are appended with the same markup function the build uses.
  Month sections use `content-visibility: auto`.

## Photo page (`/photo/<id>/`)

No navigation rail: the photo gets the whole viewport (`100dvh`).

Desktop / tablet:

```
[← Back]                                   [copy link] [info]
[‹]                 photo (contain)                  [›]  │ info panel
                    filmstrip                            │ 340 px, when open
```

- **Photo**: fitted inside the free area, never upscaled beyond its pixels; `srcset`
  800 / 1600 / 2560 (4096 is for zoom only), high fetch priority, blurred ThumbHash
  placeholder behind it.
- **Previous / next** follow timeline order (previous = newer, next = older): real links,
  icon buttons at the left and right edges; ← / → keys. `Esc` goes back, `i` toggles info.
- **Back** links to `/`; when the visitor came from the timeline it goes back in history so
  the scroll position is kept.
- **Copy link** copies the canonical URL and confirms in a live region.
- **Filmstrip**: the current photo with three neighbours on each side (two on mobile),
  56 px high, current one outlined in the accent colour.
- **Info panel** — a typographic column, no boxes. Small uppercase muted labels, values in
  body type, tabular numerals. Order: title (falls back to the formatted date), description,
  date and time, file name, album, tags, location (place names, coordinates, link to
  OpenStreetMap), technical (pixel size, camera, lens, `70 mm · ƒ/4 · 1/160 s · ISO 5000`).
  Rows without data are not rendered.
- Mobile: bottom bar with previous, info, copy link, next. With info closed the photo is
  vertically centred; with info open the photo sits at the top and the info flows below it
  as a normal scrolling page.
- Head: title, description, canonical, `og:image` = the JPEG variant (absolute URL).

## Later in this stage (2b)

Zoom (click / `z`, wheel, pinch, drag; loads the 4096 variant), swipe between photos on
touch, continuous grid scaling with Ctrl + wheel and pinch, end-to-end tests.
