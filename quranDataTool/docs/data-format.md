# Data format: source of truth, workspace and export

Status: **proposal, pending review.** The bbox editor is not built yet. This
document fixes what the server and the editor read and write.

## 1. Principle

One **directory layout** describes the data, whether it lives on the CDN, in a
local clone of the CDN tree, or in an unfinished editing session. Only the
**source** changes:

| Source        | Where it lives                                   | Writable                 |
| ------------- | ------------------------------------------------ | ------------------------ |
| `remote`      | `https://cdn.kuttab-othman.workers.dev`           | no, read only            |
| `local`       | a folder shaped like the CDN tree (configured)    | no, read only            |
| `workspace`   | the tool's own folder for unfinished work         | yes                      |

Writing happens in two places only: the **workspace** (save as you go) and an
**export folder** (a complete CDN tree). Pushing to the CDN stays manual: you
copy the export into `othman-cdn/dist/cdn/public/` and run `wrangler deploy`
yourself. The tool never pushes.

## 2. CDN tree (what is published)

This is the tree `othman-cdn` already produces (`dist/cdn/public/`). The app
reads these exact paths. No extra keys are added, so the app is unaffected.

```
<root>/
  editions.json                              # { "<id>": Edition }
  quran.json                                 # surah metadata, unchanged
  <Edition>/                                 # Tajweed | MedinaOld | Warsh1
    book_<Edition>_bbox_norm.json            # CANONICAL: surah-keyed
    book_<Edition>_bbox_reversed_norm.json   # DERIVED: page-keyed
    pages/NNN.png                            # 3-digit page number, read only
```

`editions.json` keeps its current shape (`name`, `riwaya`, `base_url`,
`bbox_*_url`, `first_page`, `last_page`, `theme_color`). `base_url` and the
`*_url` fields are the only parts that differ between remote and local roots.
The server rewrites them to its own URLs when it serves the file.

### 2.1 Canonical file: `book_<Edition>_bbox_norm.json`

```json
{
  "surahs": {
    "1": {
      "ayat": {
        "1": {
          "absolute_number": 1,
          "page_num": 1,
          "bboxes": [{ "top": 0.232, "left": 0.254, "bottom": 0.304, "right": 0.731 }]
        }
      }
    }
  }
}
```

- Keys: surah number (`"1".."114"`), then ayah number inside the surah.
- `bboxes`: normalized to the page image. Every value is in `0..1`, `top < bottom`,
  `left < right`, rounded to 3 decimals (as `quran_scraper_norm.py` does).
- An ayah can have several boxes (line splits).
- This is the only file a human edits.

### 2.2 Derived file: `book_<Edition>_bbox_reversed_norm.json`

```json
{
  "1": {
    "ayat": {
      "1": { "absolute_number": 1, "bboxes": [{ "top": 0.232, "left": 0.254, "bottom": 0.304, "right": 0.731 }], "surah": 1 }
    }
  }
}
```

Generated from the canonical file the same way `utils.reverse_quran_map` does.
**Never edited directly.** Export always regenerates it, so the two published
files cannot drift apart.

## 3. Workspace (unfinished work)

A workspace is a **full copy** of one edition's canonical file plus a manifest.
Saving never touches the source.

```
<workspace>/
  <Edition>/
    book_<Edition>_bbox_norm.json    # full edited canonical file (same shape as 2.1)
    manifest.json
```

`manifest.json`

```json
{
  "format": 1,
  "edition": "Tajweed",
  "base": {
    "source": "remote",
    "url": "https://cdn.kuttab-othman.workers.dev/Tajweed/book_Tajweed_bbox_norm.json",
    "sha256": "<hash of the base canonical file when the workspace was created>"
  },
  "createdAt": "2026-12-08T10:00:00Z",
  "updatedAt": "2026-12-08T11:30:00Z"
}
```

The manifest's `format` is for the tool only. It is never written into published
files. When a workspace is opened and the base file's `sha256` no longer matches
the current source, the tool warns before you continue editing.

## 4. Sources and the server

The browser never reads folders or talks to the CDN directly. A **small Node
server** (`server/`, next to `src/`) does this. It reads and writes the
filesystem and proxies the CDN, which also avoids browser CORS limits.

Server configuration (`quranDataTool.config.json`, not committed):

```json
{
  "localRoot": "C:\\Users\\elkar\\work\\othman\\othman-cdn\\dist\\cdn\\public",
  "workspaceRoot": "C:\\Users\\elkar\\work\\othman\\quran-data-workspace",
  "exportRoot": "C:\\Users\\elkar\\work\\othman\\quran-data-export"
}
```

Source ids: `remote`, `local` (the `localRoot` tree), `workspace`.

## 5. Server API (proposed)

All responses are JSON. Errors return `{ "error": "<message>", "details": [...] }`.

| Method | Path                                             | Purpose                                                       |
| ------ | ------------------------------------------------ | ------------------------------------------------------------- |
| GET    | `/api/sources`                                   | list sources and whether each one is available                |
| GET    | `/api/:source/editions`                          | `editions.json`, with URLs rewritten to this server           |
| GET    | `/api/:source/:edition/bboxes`                   | canonical file (`_bbox_norm.json`)                            |
| GET    | `/api/:source/:edition/bboxes/reversed`          | derived page-keyed file, built on the server                  |
| GET    | `/api/:source/:edition/pages/:page.png`          | page image (proxied from remote, read from local)             |
| GET    | `/api/workspace/:edition`                        | workspace manifest plus canonical file, or 404                |
| PUT    | `/api/workspace/:edition`                        | save the full canonical file and manifest (validated)         |
| DELETE | `/api/workspace/:edition`                        | discard the workspace                                         |
| POST   | `/api/export`                                    | write a full CDN tree from a workspace (section 7)            |
| POST   | `/api/validate`                                  | validate a canonical file without saving (for live feedback)  |

`:source` is `remote` or `local`. Writing is only possible under `workspace` and
the export root.

## 6. Load and save rules

1. Pick a **source** and an **edition**.
2. If a workspace exists for that edition, open the workspace copy and show a
   note with its base hash. Otherwise open the source's canonical file.
3. Validate on open (section 8). Report problems; do not silently repair them.
4. Save writes the whole canonical file to the workspace, after validation
   passes. Invalid edits can be kept in the browser but cannot be saved.

## 7. Export

`POST /api/export` with `{ "edition": "Tajweed" }` writes a complete CDN tree to
the export root:

1. read the workspace canonical file (must exist and validate)
2. write `editions.json` and `quran.json` unchanged from the **base** source
3. write `<Edition>/book_<Edition>_bbox_norm.json` (the canonical file)
4. derive and write `<Edition>/book_<Edition>_bbox_reversed_norm.json`
5. **do not copy pages**: they are read only and stay on the CDN
6. write `export-report.json` in the export root (validation results, counts,
   base hash, timestamp). It is not published.

Files use `ensure_ascii=false`, 2-space indent, and no extra keys, matching
the existing pipeline output. Export never overwrites the workspace.

## 8. Validation

| Rule                                                    | Editor (on change) | Save / export |
| ------------------------------------------------------- | ------------------ | ------------- |
| Every value in `0..1`, `top < bottom`, `left < right`   | warn               | **block**     |
| `absolute_number` is an integer in `1..6236`            | warn               | **block**     |
| `absolute_number` unique across the edition             | warn               | **block**     |
| `page_num` within the edition's `first_page..last_page` | warn               | **block**     |
| Surah key equals the ayah's surah                       | warn               | **block**     |
| Every ayah `1..6236` present                            | info               | warn on export |
| Derived file rebuilt from canonical with no loss        | n/a                | **check**     |

Current data (checked on the deployed Tajweed files) shows why this matters:

- canonical file: 6231 ayah entries, **6226 distinct** `absolute_number`
  (5 duplicates; 10 numbers missing out of 6236);
- derived file: **6115 distinct** ayat. That is 111 fewer than the canonical file,
  and 3 ayat sit on a different page than in the canonical file.

The two published files therefore disagree today. Export fixes this by
rebuilding the derived file, and the report lists the ayat to look at.

## 9. Decided and open

Decided:

- canonical edit file = surah-keyed `book_<Edition>_bbox_norm.json`; the page-keyed
  file is always derived;
- unfinished work = full edited copy in the workspace (not an overlay);
- local data is accessed through the small server, not browser folder pickers.

Open:

1. **Server stack**: a standalone Node server (proposed, `server/`, run next to
   Vite with one command), or a Vite dev-server plugin (fewer moving parts, but
   it only runs in dev)?
2. **Remote caching**: should the server cache CDN responses on disk (so offline
   work and repeated loads are fast), or always fetch?
3. **Export root**: a fixed folder from the config (proposed), or chosen each time?

## 10. Implementation status

Built: standalone server (\server/\, \
pm run server\), shared format (\shared/format.ts\), workspace save/load/discard, dated export folders under \exports/<YYYY-MM-DD_HH-mm-ss>/\ (editions.json, quran.json, the edited edition's canonical and page-keyed files, export-report.json). Publishing is manual: copy the export into the CDN tree yourself.

Editor: select, move, corner-resize and draw boxes; undo/redo; save and export are blocked while validation errors remain. Issues are listed with *Go to* and *Remove entry* actions. Flagged boxes are outlined in red (errors) or amber (warnings) with the issue label shown next to the ayah label, and the selected issue box is scrolled into view.

Known data issue, not changed: the page-keyed file loses ayat whose ayah number collides on a page (109 collisions in the current Tajweed data, reported in export-report.json). The app keys ayat by ayah number, so fixing it needs a decision on the published format.

## 11. Page rules

Each page can carry an editor rule, stored in the workspace as `page-rules.json` (never published):

- `frame`: `{ top, left, bottom, right }` in 0..1, the rectangle boxes cannot leave. It is drawn as a dashed outline with four draggable edge handles; while an edge is dragged, a 4x loupe shows the page content at that edge with a crosshair.
- `height`: one box height for the page, bounded by `minHeight`/`maxHeight`. A slider sets it; releasing applies it to every box on the page, keeping each box centred. A new box uses the page height.

While a page has a rule, boxes can only be moved inside the frame and resized on their left and right edges; the height stays fixed. Validation reports `outside_frame` and `height_mismatch` errors when a box breaks the rule, and save/export are blocked until they are fixed.

## 12. Overlaps

Boxes on the same page must not overlap. Two boxes overlap when their intersection is larger than 0.006 on both axes, which ignores adjacent lines that merely touch. Overlaps are errors: both boxes are outlined in red with an `overlapping box` label, and save/export is blocked.

The **Fix it** button next to the validation log resolves every overlap in the edition in one undoable step. For each pair it trims the horizontal edges at the middle of the overlap; tops and bottoms never change, so boxes stay on their text line. Pairs too narrow to split are left for manual correction and listed in the feedback. Any box can still be dragged or resized by hand.
