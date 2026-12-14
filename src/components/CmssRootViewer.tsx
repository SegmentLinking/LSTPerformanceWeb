import React, { useEffect, useRef, useState } from 'react';
import {
  CMSS_GROUP_LABELS,
  formatCategoryName,
  formatCmssStemLabel,
} from '../plotLayout';
import type { CmssRootCanvasEntry, ParsedCmssRootArchive } from '../rootPlotData';
import { loadJsRootDraw } from '../rootPlotData';

interface CmssRootViewerProps {
  archive: ParsedCmssRootArchive;
  modeToggle?: React.ReactNode;
}

const CmssRootViewer: React.FC<CmssRootViewerProps> = ({ archive, modeToggle }) => {
  const [category, setCategory] = useState('');
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<CmssRootCanvasEntry | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  // Initialize from URL params when archive changes
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const params = new URLSearchParams(window.location.search);
    const firstCat = archive.categories[0] ?? '';
    const urlCat = params.get('cat') ?? '';
    const resolvedCat = archive.categories.includes(urlCat) ? urlCat : firstCat;
    setCategory(resolvedCat);

    const groups = archive.groupsForCategory.get(resolvedCat) ?? [];
    const urlGrp = params.get('grp') ?? '';
    const resolvedGrp = groups.includes(urlGrp) ? urlGrp : (groups[0] ?? '');
    setGroup(resolvedGrp);

    const entries = archive.entriesForCategoryGroup.get(`${resolvedCat}\x00${resolvedGrp}`) ?? [];
    const urlPlot = params.get('plot') ?? '';
    const matched = urlPlot ? entries.find(e => e.stem === urlPlot) : undefined;
    setSelected(matched ?? entries[0] ?? null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [archive]);

  // Sync nav state -> URL
  useEffect(() => {
    if (!category) return;
    const url = new URL(window.location.href);
    url.searchParams.set('cat', category);
    url.searchParams.set('grp', group);
    if (selected) {
      url.searchParams.set('plot', selected.stem);
    } else {
      url.searchParams.delete('plot');
    }
    url.searchParams.delete('ds');
    url.searchParams.delete('obj');
    url.searchParams.delete('metric');
    url.searchParams.delete('sel');
    url.searchParams.delete('charge');
    window.history.replaceState({}, '', url);
  }, [category, group, selected]);

  // Render active TCanvas with JSROOT
  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container || !selected) return;

    let cancelled = false;
    let jsrootRef: Awaited<ReturnType<typeof loadJsRootDraw>> | null = null;

    setIsDrawing(true);
    setDrawError(null);

    (async () => {
      try {
        const jsroot = await loadJsRootDraw();
        jsrootRef = jsroot;
        if (cancelled) return;
        jsroot.cleanup(container);
        container.innerHTML = '';

        const file = archive.files[selected.fileIndex];
        if (!file) throw new Error('ROOT file handle missing');
        const obj = await file.readObject(selected.objectPath);
        if (cancelled) return;
        if (!obj) throw new Error(`Object not found: ${selected.objectPath}`);

        await jsroot.draw(container, obj, '');
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to draw ROOT TCanvas:', err);
          setDrawError(`Failed to render canvas "${selected.stem}".`);
        }
      } finally {
        if (!cancelled) setIsDrawing(false);
      }
    })();

    return () => {
      cancelled = true;
      if (jsrootRef && container) {
        try {
          jsrootRef.cleanup(container);
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [archive, selected]);

  const groups = archive.groupsForCategory.get(category) ?? [];
  const entries = archive.entriesForCategoryGroup.get(`${category}\x00${group}`) ?? [];

  const handleCategoryChange = (cat: string) => {
    setCategory(cat);
    const nextGroup = archive.groupsForCategory.get(cat)?.[0] ?? '';
    setGroup(nextGroup);
    const nextEntries = archive.entriesForCategoryGroup.get(`${cat}\x00${nextGroup}`) ?? [];
    setSelected(nextEntries[0] ?? null);
  };

  const handleGroupChange = (g: string) => {
    setGroup(g);
    const nextEntries = archive.entriesForCategoryGroup.get(`${category}\x00${g}`) ?? [];
    setSelected(nextEntries[0] ?? null);
  };

  return (
    <div className="plot-viewer">
      <div className="nav-bar">
        {modeToggle}

        {archive.categories.length > 0 && (
          <div className="nav-group">
            <span className="nav-label">Category:</span>
            <div className="nav-tabs">
              {archive.categories.map(cat => (
                <button
                  key={cat}
                  className={`nav-tab ${category === cat ? 'active' : ''}`}
                  onClick={() => handleCategoryChange(cat)}
                >
                  {formatCategoryName(cat)}
                </button>
              ))}
            </div>
          </div>
        )}

        {groups.length > 0 && (
          <div className="nav-group">
            <span className="nav-label">Group:</span>
            <div className="nav-tabs">
              {groups.map(g => (
                <button
                  key={g}
                  className={`nav-tab ${group === g ? 'active' : ''}`}
                  onClick={() => handleGroupChange(g)}
                >
                  {CMSS_GROUP_LABELS[g] ?? g}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="cmss-root-body">
        <div className="cmss-root-list">
          {entries.map(entry => (
            <button
              key={`${entry.fileIndex}:${entry.objectPath}`}
              type="button"
              className={`cmss-root-list-item ${
                selected?.objectPath === entry.objectPath && selected?.fileIndex === entry.fileIndex
                  ? 'active'
                  : ''
              }`}
              onClick={() => setSelected(entry)}
              title={entry.stem}
            >
              {formatCmssStemLabel(entry.stem, group)}
            </button>
          ))}
        </div>

        <div className="cmss-root-canvas-pane">
          {selected && (
            <div className="cmss-root-canvas-header">
              <span>{selected.stem}</span>
              {isDrawing && <span className="cmss-root-drawing-badge">Rendering…</span>}
            </div>
          )}
          {drawError && <div className="error-message">{drawError}</div>}
          <div ref={canvasHostRef} className="cmss-root-canvas-host" />
        </div>
      </div>
    </div>
  );
};

export default CmssRootViewer;
