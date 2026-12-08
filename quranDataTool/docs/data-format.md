# Data format: sources, local copy and export

## 1. Sources

The editor has two sources:

| Source | Where it lives | Writable |
| ------ | -------------- | -------- |
| `remote` | `https://cdn.kuttab-othman.workers.dev` | no, read only |
| `local` | `data/local` (configurable) | yes |

The **+** button next to the source select creates the local copy. It fetches
`editions.json`, `quran.json`, every edition's canonical bbox file, and (on by
default) every page image into `data/local`. When it finishes, the editor
switches to `local`. Page images not copied yet are proxied from the CDN on
first view and cached locally.

Publishing stays manual: **Export** writes a CDN tree into `exports/<timestamp>/`,
and you copy it into `othman-cdn/dist/cdn/public/` and run `wrangler deploy`
yourself. The tool never pushes.

## 2. Published tree

Both sources and the export use the same tree:

```
<root>/
  editions.json
  quran.json
  <Edition>/                                  # Tajweed | MedinaOld | Warsh1
    book_<Edition>_bbox_norm.json             # canonical, surah-keyed
    book_<Edition>_bbox_reversed_norm.json    # derived, page-keyed
    book_<Edition>_page-rules.json            # local only (not exported)
    pages/NNN.png                             # read only
```

`book_<Edition>_bbox_norm.json`:

```json
{ "surahs": { "1": { "ayat": { "1": { "absolute_number": 1, "page_num": 1,
  "bboxes": [{ "top": 0.232, "left": 0.254, "bottom": 0.304, "right": 0.731 }] } } } } }
```

Values are normalized to the page image (0..1, 3 decimals). The page-keyed file
is regenerated from the canonical file on export, exactly like
`othman-cdn`'s `utils.reverse_quran_map`, and is never edited. That format keys
ayat by in-surah ayah number, so two surahs with the same ayah number on one
page collide; the later surah wins and the loss is listed in the export report.

The local rule file `<Edition>/page-rules.json` is written next to the canonical
file. It is never exported.

## 3. Server API

A standalone Node server (`server/`, `npm run server`) reads and writes the local
tree and proxies the CDN.

| Method | Path | Purpose |
| ------ | ---- | ------- |
| GET | `/api/sources` | the two sources and whether local is initialized |
| GET | `/api/local/status` | local root, per-edition page counts, init job |
| POST | `/api/local/init` | start the local copy (`{ pages, editions }`) |
| GET | `/api/:source/editions` | `editions.json` |
| GET | `/api/:source/:edition/bboxes` | `{ canonical, rules, base }` |
| PUT | `/api/local/:edition` | save `{ canonical, rules }` (validated) |
| GET | `/api/:source/:edition/pages/NNN.png` | page image (local caches remote misses) |
| POST | `/api/export` | write `exports/<timestamp>/` for one edition |
| GET | `/api/exports` | existing exports |

## 4. Validation

| Rule | Save / export |
| ---- | ------------- |
| Every value 0..1, `top < bottom`, `left < right` | block |
| `absolute_number` integer 1..6236, unique per edition | block |
| `page_num` within the edition's page range | block |
| Boxes outside the page frame (when a rule exists) | block |
| Box height differs from the page height (when a rule exists) | block |
| Two boxes on a page overlap by more than 0.006 on both axes | block |
| Every ayah 1..6236 present | warn on export |

## 5. Page rules

Each page can carry a rule, stored in the local `page-rules.json`:

- `frame`: the rectangle boxes cannot leave. Drawn dashed, with four draggable
  edges and a circular 4x loupe (crosshair at the pointer) while dragging.
- `height`: one box height for the page, bounded by `minHeight`/`maxHeight`.
  Releasing the slider applies it to every box on the page, keeping each box
  centred. New boxes use it.
- While a rule exists, boxes move inside the frame and resize on their left and
  right edges only.
- **Reset rule** recalculates the frame and height from the page's boxes.

## 6. Overlaps

Boxes on a page must not overlap (tolerance 0.006, so adjacent lines that touch
are fine). Overlapping boxes are outlined in red and labelled. **Fix it**, next
to the validation log, resolves every overlap in the edition in one undoable
step: it trims horizontal edges at the middle of the overlap, and falls back to
a vertical split (only on pages without a fixed-height rule) when the boxes
cannot be split horizontally. Pairs it cannot split are listed for manual work.

## 7. Keyboard

`Ctrl+Z` undo, `Ctrl+Shift+Z` redo, `Ctrl+C` / `Ctrl+V` copy and paste a box
(paste targets the same ayah and jumps to its page), `Ctrl+S` save local,
`Ctrl+Shift+S` export, arrows change page, `Delete` removes the selected box.

## 8. Actions menu and page segmentation

The **Actions** select in the top bar runs page-level operations: **Segment page**,
**Fix overlaps** and **Reset rule**.

**Segment page** works inside the page rule frame (created from the current boxes
if none exists):

1. Ink mask from luminance, with continuous rows/columns (page ornaments and
   borders) removed by projection.
2. Text lines from the row profile, words from column gaps inside each line
   (Arabic order: right to left).
3. Ayah ornaments detected as saturated connected components whose bounding box
   is small and near-square with a light centre (the medallion ring).
4. Words are assigned to ayat by the ornament they follow. When the resulting
   groups match the page's ayat, the ayah boxes are rebuilt from those groups.
   Otherwise the ayah boundaries are kept and each existing ayah box is split
   into word boxes instead; the toast reports which path ran.
5. The result is passed through the overlap fixer in the same undo step, and
   the page height rule is applied to every produced box.

Limitations: ayah regrouping depends on medallion detection and can fail on
editions whose ornaments are not coloured rings (for example dark-ink
ornaments), in which case the word-splitting fallback is used. Word boxes follow
the page fixed-height rule, so with a large height they can look taller than the
text line. Everything is undoable and can be corrected by hand.

## 9. Word splitting

Word splitting can be launched for a **selected ayah**, the **current page**, or the
**whole Quran** (every page of the edition). It runs the same ink projection per
ayah area, assigns at most one set of word boxes to each ayah, applies the
page's height rule where one exists, and resolves overlaps in the same undoable
step. A progress bar with a stop control appears in the left menu; stopping
applies the pages finished so far.

The left menu holds collapsible sections:

- **Word splitting** - space tolerance slider (word gap, 0.1%-2%), the three
  scope buttons, and progress.
- **View** - the "Word boxes" switch draws each ayah's sub-boxes grey and
  translucent inside a dashed outline of the whole ayah.
- **Page rule** - the frame, height slider and reset control.

The **Actions** select in the top bar repeats the split scopes plus "Segment page
(ornaments)", "Fix overlaps" and "Reset rule".

## 10. Async jobs

Word splitting is queued per ayah: one task per ayah, pulled by a worker pool
(default 4 workers, selectable 1-8 in the left menu), bounded by a counting
semaphore. Page segmentation is memoised per page and runs behind its own
semaphore, so a page image is analysed once even when many ayah tasks need it.
A word that falls inside several overlapping ayah boxes is claimed by the ayah
with the lowest absolute number, so concurrent workers never duplicate it.

A **job dialog** opens when work starts: scope, ayat processed / total, percent,
elapsed time, and Stop (finish in-flight tasks, keep completed pages) or Hide.
The sidebar keeps a compact "Running x/y" entry with **View job**. Results are
applied to the latest document, so edits made while the job runs are kept.

### Page zoom

Scrolling the wheel over the page zone zooms in (scroll up) or out (scroll down)
by scaling both axes together (30%-200%). Alt+scroll is left for normal panning,
and the width and height sliders still scale each axis independently.
