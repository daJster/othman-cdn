# quranDataTool

Small review tool to check the normalized page bboxes hosted on the Quran CDN.

- Pages and bboxes come from `https://cdn.kuttab-othman.workers.dev` (`editions.json`, `*_bbox_reversed_norm.json`), the same sources `othman-app` uses.
- Every bbox is drawn with its own colour; hover a box to see `surah:ayah · #absolute`.
- Previous / Next (or the arrow keys) step through pages; the edition list switches between editions and keeps the current page when it is in range.
- Width and Height are scaled independently. The boxes are positioned in percentages of the page image, so they follow every resize.
- Neighbouring pages (±2) are preloaded, and every edition's bbox file is fetched once and cached.

## Run

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # tsc -b && vite build
npm run lint
```

Stack: React 19, TypeScript, Vite, Tailwind v4, shadcn/ui (Radix).
