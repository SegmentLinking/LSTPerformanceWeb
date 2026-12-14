# AGENTS.md

## Overview

LSTPerformanceWeb is a static React + TypeScript + Vite single-page application for browsing LST (Line Segment Tracking) CI performance plots. There is no backend: the app fetches run directories from GitHub archive repositories, downloads and decompresses `plots.tar.gz` tarballs in the browser (`fflate` + `js-untar`), and renders PDF plots with `react-pdf` / PDF.js.

Production builds deploy automatically to GitHub Pages on pushes to `main` via `.github/workflows/deploy.yml`.

## Commands

```bash
npm install          # Install dependencies (CI uses `npm ci` on Node 20)
npm run dev          # Start Vite dev server
npm run lint         # Run ESLint across the repo
npm run build        # Type-check (`tsc -b`) and build production bundle to `dist/`
npm run preview      # Preview the production build locally
```

There is no automated test suite yet. Verify changes by running `npm run lint && npm run build` (the same checks CI runs).

## Architecture

### Data Flow

1. **Archive discovery (`src/api.ts`, `src/App.tsx`)**: On mount, `App.tsx` fetches top-level directories from the repositories configured in `REPOS` (under the `SegmentLinking` GitHub org):
   - `lst-performance-plots-archive-2026` (`main` branch)
   - `TrackLooper-plots-archive` (`cmssw` branch)
2. **Sidebar tree (`src/components/Sidebar.tsx`)**: Directory names are split on `_` into a 3-level tree (`PR` → `commit` → `run`) with live substring search. Naming conventions parsed here:
   - `<PR>_<commit>[_<YYYYMMDDHHMM>]_<rest>`
   - Hardware tags: `_gpu` / `_cpu` suffix
   - Sample tag: `_qcd` segment (`/_qcd(_|$)/`)
   - Timestamp: 12-digit `YYYYMMDDHHMM` in the third segment
   - Repo badge: `2026` vs `Legacy`
3. **Download & extraction (`src/api.ts`, `src/decompress.ts`)**: Selecting a run aborts any in-flight download, revokes previous blob URLs via `revokeFileUrls`, fetches `plots.tar.gz` from `raw.githubusercontent.com`, gunzips and untars it client-side, and keeps only `.pdf` entries as object URLs.
4. **Layout parsing (`src/plotLayout.ts`)**: Categorizes extracted PDFs into one of two structured formats (plus a flat fallback):
   - **MTV runs (`parseFiles`)**: Matches `*/<dataset>/mtv/(var|den|num|ratio)/<stem>.pdf`. Main plots come from `var/`:
     - Efficiency: `<objectType>_<selection>_<pdgid>_<charge>_eff_<variable>` (selections: `base`, `loweta`, `xtr`, `vtr`)
     - Reco metrics: `<objectType>_<metric>_<variable>`
     - Breakdowns: `<mainStem>_(den|num|ratio)<index>`
     - Navigation maps use null-byte (`\x00`) composite keys via `makeNavKey`.
   - **CMSSW runs (`parseCmssFiles`)**: Matches `*/<category>/<stem>.pdf` (excluding `/mtv/`). Plots are grouped by stem prefix (`CMSS_GROUP_PREFIXES` — keep longer/more-specific prefixes before shorter ones, e.g. `distsim` before `dist`).
5. **Viewers (`src/components/`)**: `PlotViewer.tsx` dispatches between:
   - **MTV viewer**: `PlotViewer` (dataset/object/metric/selection/charge nav bar) → `PlotGrid` (sections by PDG ID for `eff`, flat grid for reco metrics) → `PlotDetail` (main ratio PDF + den/num/ratio breakdowns).
   - **CMSSW viewer (`CmssPlotViewer.tsx`)**: Category and group tabs → thumbnail grid → single-PDF detail view.
   - **Fallback (`FlatPdfViewer.tsx`)**: Resizable directory-grouped file list + single-PDF pane for archives that match neither MTV nor CMSSW layouts.
   - **Thumbnails (`PlotThumbnail.tsx`)**: Lazy-renders PDFs at `width={200}` using `IntersectionObserver` (`rootMargin: '300px'`) to avoid rendering hundreds of canvases eagerly.

### Styling & Helpers

- Plain CSS in `src/App.css` and `src/index.css` using CSS custom properties in `:root` (no CSS framework).
- `src/hooks/useWindowWidth.ts` tracks viewport width for responsive PDF sizing in detail views.

## Conventions & Gotchas

- **TypeScript compiler settings (`tsconfig.app.json`)**: `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, and `noUnusedParameters` are enabled. Use `import type` for type-only imports and avoid non-erasable TypeScript syntax (such as `enum` or constructor parameter properties).
- **URL deep-linking**: Active navigation state is synced with query parameters:
  - `App.tsx`: `run` (uses `pushState`)
  - `PlotViewer.tsx` (MTV): `ds`, `obj`, `metric`, `sel`, `charge`, `plot` (uses `replaceState`, clears `cat`/`grp`)
  - `CmssPlotViewer.tsx` (CMSSW): `cat`, `grp`, `plot` (uses `replaceState`, clears MTV params)
- **Relative asset paths**: `vite.config.ts` sets `base: './'` for GitHub Pages compatibility. Reference files in `public/` using `import.meta.env.BASE_URL` (e.g., `${import.meta.env.BASE_URL}logo.png`).
- **PDF.js worker**: Configured once in `src/main.tsx` via `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)`.
- **Blob URL cleanup**: Always call `revokeFileUrls` before replacing or clearing `plotFiles` to avoid leaking memory across run switches.
