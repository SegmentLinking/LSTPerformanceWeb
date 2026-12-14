import React, { useId, useMemo, useRef, useState } from 'react';
import type { PlotPoint, PlotSeries } from '../rootPlotData';

export interface RatioSeries {
  id: string;
  label: string;
  color: string;
  points: PlotPoint[];
  linkedSeriesIds?: string[];
}

interface RootHistogramChartProps {
  series: PlotSeries[];
  ratioSeries?: RatioSeries[];
  ratioLabel?: string;
  xLabel?: string;
  yLabel?: string;
  title?: string;
  defaultLogX?: boolean;
  defaultLogY?: boolean;
  compact?: boolean;
  width?: number;
  height?: number;
  yDomainHint?: [number, number];
  downloadName?: string;
}

function niceTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [min];
  }
  const range = max - min;
  const roughStep = range / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let step: number;
  if (norm <= 1.5) step = 1 * mag;
  else if (norm <= 3) step = 2 * mag;
  else if (norm <= 7) step = 5 * mag;
  else step = 10 * mag;

  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(clean);
  }
  return ticks;
}

function logTicks(min: number, max: number, compact: boolean): number[] {
  if (min <= 0 || max <= min) return [];
  const eMin = Math.floor(Math.log10(min));
  const eMax = Math.ceil(Math.log10(max));
  const ticks: number[] = [];
  const mults = compact ? [1] : [1, 2, 5];
  for (let e = eMin; e <= eMax; e++) {
    const base = Math.pow(10, e);
    for (const m of mults) {
      const v = m * base;
      if (v >= min * 0.999 && v <= max * 1.001) {
        ticks.push(Number(v.toPrecision(6)));
      }
    }
  }
  if (ticks.length < 2) {
    for (let e = eMin; e <= eMax; e++) {
      const v = Math.pow(10, e);
      if (v >= min * 0.5 && v <= max * 2) ticks.push(v);
    }
  }
  return ticks;
}

function formatTick(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    return v.toExponential(1).replace('e+', 'e');
  }
  if (abs >= 100) return v.toFixed(0);
  if (abs >= 10) return Number(v.toFixed(1)).toString();
  if (abs >= 1) return Number(v.toFixed(2)).toString();
  return Number(v.toFixed(3)).toString();
}

function formatValue(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e5 || abs < 1e-4) return v.toExponential(3);
  if (abs >= 1000) return v.toFixed(1);
  if (abs >= 10) return v.toFixed(2);
  return v.toFixed(4);
}

const RootHistogramChart: React.FC<RootHistogramChartProps> = ({
  series,
  ratioSeries,
  ratioLabel = 'Ratio',
  xLabel = '',
  yLabel = '',
  title,
  defaultLogX = false,
  defaultLogY = false,
  compact = false,
  width,
  height,
  yDomainHint,
  downloadName = 'plot',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [logX, setLogX] = useState(defaultLogX);
  const [logY, setLogY] = useState(defaultLogY);
  const [showTooltip, setShowTooltip] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [hoverX, setHoverX] = useState<number | null>(null);

  const visibleSeries = useMemo(
    () => series.filter(s => !hiddenIds.has(s.id)),
    [series, hiddenIds]
  );

  const visibleRatioSeries = useMemo(
    () =>
      (ratioSeries ?? []).filter(rs => {
        if (hiddenIds.has(rs.id)) return false;
        if (rs.linkedSeriesIds && rs.linkedSeriesIds.some(id => hiddenIds.has(id))) {
          return false;
        }
        return true;
      }),
    [ratioSeries, hiddenIds]
  );

  const hasStyledSeries = useMemo(
    () => series.some(s => s.dashed || s.hollow),
    [series]
  );

  const hasRatio = !compact && visibleRatioSeries.length > 0;

  const svgWidth = width ?? (compact ? 200 : 780);
  const mainHeight = height ?? (compact ? 150 : 380);
  const ratioHeight = hasRatio ? 130 : 0;
  const ratioGap = hasRatio ? 14 : 0;
  const totalHeight = mainHeight + ratioGap + ratioHeight;

  const pad = compact
    ? { left: 28, right: 8, top: 8, bottom: 20 }
    : { left: 64, right: 20, top: title ? 32 : 16, bottom: hasRatio ? 10 : 44 };

  const ratioPadBottom = 42;
  const plotW = Math.max(40, svgWidth - pad.left - pad.right);
  const mainPlotH = Math.max(40, mainHeight - pad.top - pad.bottom);
  const ratioTop = mainHeight + ratioGap;
  const ratioPlotH = hasRatio ? Math.max(40, ratioHeight - ratioPadBottom) : 0;

  // Compute X and Y domains
  const { xMin, xMax, effectiveLogX, yMin, yMax, effectiveLogY, rMin, rMax } = useMemo(() => {
    const allPts = visibleSeries.flatMap(s => s.points);
    if (allPts.length === 0) {
      return {
        xMin: 0,
        xMax: 1,
        effectiveLogX: false,
        yMin: 0,
        yMax: 1,
        effectiveLogY: false,
        rMin: 0.8,
        rMax: 1.2,
      };
    }

    let rawXMin = Infinity;
    let rawXMax = -Infinity;
    let minPosX = Infinity;
    for (const p of allPts) {
      if (p.xLow < rawXMin) rawXMin = p.xLow;
      if (p.xHigh > rawXMax) rawXMax = p.xHigh;
      if (p.xLow > 0 && p.xLow < minPosX) minPosX = p.xLow;
      else if (p.xCenter > 0 && p.xCenter < minPosX) minPosX = p.xCenter;
    }

    const canLogX = logX && rawXMax > 0 && Number.isFinite(minPosX);
    const effXMin = canLogX ? (rawXMin > 0 ? rawXMin : minPosX * 0.5) : rawXMin;
    const effXMax = rawXMax > effXMin ? rawXMax : effXMin + 1;

    let rawYMin = Infinity;
    let rawYMax = -Infinity;
    let minPosY = Infinity;
    for (const p of allPts) {
      const lo = p.y - p.eyLow;
      const hi = p.y + p.eyHigh;
      if (lo < rawYMin) rawYMin = lo;
      if (hi > rawYMax) rawYMax = hi;
      if (p.y > 0 && p.y < minPosY) minPosY = p.y;
    }

    const canLogY = logY && rawYMax > 0 && Number.isFinite(minPosY);
    let effYMin: number;
    let effYMax: number;

    if (canLogY) {
      effYMin = Math.max(minPosY * 0.5, 1e-4);
      effYMax = rawYMax * 2.5;
    } else if (yDomainHint) {
      effYMin = Math.min(yDomainHint[0], Math.max(0, rawYMin));
      effYMax = Math.max(yDomainHint[1], rawYMax * 1.05);
    } else {
      const span = Math.max(rawYMax - Math.min(0, rawYMin), 1e-6);
      effYMin = rawYMin >= 0 ? 0 : rawYMin - span * 0.08;
      effYMax = rawYMax + span * 0.12;
      if (effYMax <= effYMin) effYMax = effYMin + 1;
    }

    // Ratio range
    let effRMin = 0.85;
    let effRMax = 1.15;
    if (hasRatio) {
      const rPts = visibleRatioSeries.flatMap(s => s.points);
      let lo = 1;
      let hi = 1;
      for (const p of rPts) {
        if (p.y > 0 && p.y < 10) {
          lo = Math.min(lo, p.y - p.eyLow);
          hi = Math.max(hi, p.y + p.eyHigh);
        }
      }
      const dev = Math.min(0.6, Math.max(0.1, Math.max(1 - lo, hi - 1) * 1.15));
      effRMin = Math.max(0, Number((1 - dev).toFixed(2)));
      effRMax = Number((1 + dev).toFixed(2));
    }

    return {
      xMin: effXMin,
      xMax: effXMax,
      effectiveLogX: canLogX,
      yMin: effYMin,
      yMax: effYMax,
      effectiveLogY: canLogY,
      rMin: effRMin,
      rMax: effRMax,
    };
  }, [visibleSeries, visibleRatioSeries, logX, logY, yDomainHint, hasRatio]);

  const mapX = (x: number): number => {
    if (effectiveLogX) {
      const clamped = Math.max(xMin, x);
      const t = (Math.log10(clamped) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin));
      return pad.left + t * plotW;
    }
    const t = (x - xMin) / (xMax - xMin);
    return pad.left + t * plotW;
  };

  const mapY = (y: number): number => {
    if (effectiveLogY) {
      const clamped = Math.max(yMin, y);
      const t = (Math.log10(clamped) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin));
      return pad.top + (1 - Math.max(0, Math.min(1, t))) * mainPlotH;
    }
    const t = (y - yMin) / (yMax - yMin);
    return pad.top + (1 - Math.max(0, Math.min(1, t))) * mainPlotH;
  };

  const mapR = (r: number): number => {
    const t = (r - rMin) / (rMax - rMin);
    return ratioTop + (1 - Math.max(0, Math.min(1, t))) * ratioPlotH;
  };

  const xTicks = useMemo(
    () => (effectiveLogX ? logTicks(xMin, xMax, compact) : niceTicks(xMin, xMax, compact ? 3 : 7)),
    [effectiveLogX, xMin, xMax, compact]
  );

  const yTicks = useMemo(
    () => (effectiveLogY ? logTicks(yMin, yMax, compact) : niceTicks(yMin, yMax, compact ? 3 : 6)),
    [effectiveLogY, yMin, yMax, compact]
  );

  const rTicks = useMemo(
    () => (hasRatio ? niceTicks(rMin, rMax, 3) : []),
    [hasRatio, rMin, rMax]
  );

  // Hover lookup: find bin containing hoverX
  const hoverInfo = useMemo(() => {
    if (compact || !showTooltip || hoverX === null) return null;
    const firstSeriesWithBin = visibleSeries.find(s =>
      s.points.some(p => hoverX >= p.xLow && hoverX <= p.xHigh)
    );
    if (!firstSeriesWithBin) return null;
    const refPt = firstSeriesWithBin.points.find(p => hoverX >= p.xLow && hoverX <= p.xHigh);
    if (!refPt) return null;

    const mainRows = visibleSeries.map(s => {
      const pt = s.points.find(p => hoverX >= p.xLow && hoverX <= p.xHigh);
      return {
        id: s.id,
        label: s.label,
        color: s.color,
        dashed: s.dashed,
        hollow: s.hollow,
        stepMode: s.stepMode,
        point: pt,
      };
    });
    const ratioRows = visibleRatioSeries.map(s => {
      const pt = s.points.find(p => hoverX >= p.xLow && hoverX <= p.xHigh);
      return { id: s.id, label: s.label, color: s.color, point: pt };
    });

    return { xLow: refPt.xLow, xHigh: refPt.xHigh, xCenter: refPt.xCenter, mainRows, ratioRows };
  }, [compact, showTooltip, hoverX, visibleSeries, visibleRatioSeries]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (compact || !showTooltip || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * svgWidth;
    if (px < pad.left || px > pad.left + plotW) {
      setHoverX(null);
      return;
    }
    const t = (px - pad.left) / plotW;
    if (effectiveLogX) {
      const logVal = Math.log10(xMin) + t * (Math.log10(xMax) - Math.log10(xMin));
      setHoverX(Math.pow(10, logVal));
    } else {
      setHoverX(xMin + t * (xMax - xMin));
    }
  };

  const toggleSeries = (id: string) => {
    setHiddenIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        const currentlyVisible = series.filter(s => !next.has(s.id)).length;
        if (currentlyVisible > 1) next.add(id);
      }
      return next;
    });
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${downloadName}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = svgWidth * scale;
      canvas.height = totalHeight * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${downloadName}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const uid = useId();
  const clipIdMain = `clip-main-${uid}`;
  const clipIdRatio = `clip-ratio-${uid}`;

  const renderStepPath = (pts: PlotPoint[]): string => {
    if (pts.length === 0) return '';
    const baseY = pad.top + mainPlotH;
    const cmds: string[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (effectiveLogX && p.xHigh <= 0) continue;
      const x1 = mapX(effectiveLogX ? Math.max(xMin, p.xLow) : p.xLow);
      const x2 = mapX(p.xHigh);
      const y = effectiveLogY && p.y <= 0 ? baseY : mapY(p.y);
      if (cmds.length === 0) {
        cmds.push(`M ${x1.toFixed(2)} ${baseY.toFixed(2)} L ${x1.toFixed(2)} ${y.toFixed(2)}`);
      } else {
        cmds.push(`L ${x1.toFixed(2)} ${y.toFixed(2)}`);
      }
      cmds.push(`L ${x2.toFixed(2)} ${y.toFixed(2)}`);
    }
    if (cmds.length > 0) {
      const last = pts[pts.length - 1];
      cmds.push(`L ${mapX(last.xHigh).toFixed(2)} ${baseY.toFixed(2)}`);
    }
    return cmds.join(' ');
  };

  const renderLegendSwatch = (s: {
    color: string;
    dashed?: boolean;
    hollow?: boolean;
    stepMode?: boolean;
  }) => {
    if (!hasStyledSeries) {
      return <span className="root-legend-swatch" style={{ backgroundColor: s.color }} />;
    }
    if (s.stepMode) {
      return (
        <svg className="root-legend-swatch-svg" width={16} height={10} viewBox="0 0 16 10" aria-hidden="true">
          <line
            x1={0}
            y1={5}
            x2={16}
            y2={5}
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dashed ? '4,2' : undefined}
          />
        </svg>
      );
    }
    return (
      <svg className="root-legend-swatch-svg" width={16} height={10} viewBox="0 0 16 10" aria-hidden="true">
        <line
          x1={0}
          y1={5}
          x2={16}
          y2={5}
          stroke={s.color}
          strokeWidth={1.5}
          strokeDasharray={s.dashed ? '3,1.5' : undefined}
        />
        <circle
          cx={8}
          cy={5}
          r={3}
          fill={s.hollow ? '#ffffff' : s.color}
          stroke={s.hollow ? s.color : undefined}
          strokeWidth={s.hollow ? 1.6 : undefined}
        />
      </svg>
    );
  };

  return (
    <div className={compact ? 'root-chart-compact' : 'root-chart-wrapper'}>
      {!compact && (
        <div className="root-chart-toolbar">
          <div className="root-chart-legend">
            {series.map(s => {
              const isHidden = hiddenIds.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`root-legend-pill ${isHidden ? 'muted' : ''}`}
                  onClick={() => toggleSeries(s.id)}
                  title={isHidden ? 'Click to show series' : 'Click to hide series'}
                >
                  {renderLegendSwatch(s)}
                  {s.label}
                </button>
              );
            })}
          </div>
          <div className="root-chart-controls">
            <label className="root-chart-toggle">
              <input
                type="checkbox"
                checked={logX}
                onChange={e => setLogX(e.target.checked)}
              />
              Log X
            </label>
            <label className="root-chart-toggle">
              <input
                type="checkbox"
                checked={logY}
                onChange={e => setLogY(e.target.checked)}
              />
              Log Y
            </label>
            <label className="root-chart-toggle">
              <input
                type="checkbox"
                checked={showTooltip}
                onChange={e => {
                  const checked = e.target.checked;
                  setShowTooltip(checked);
                  if (!checked) setHoverX(null);
                }}
              />
              Bin values
            </label>
            <button type="button" className="nav-tab" onClick={handleDownloadSvg}>
              SVG
            </button>
            <button type="button" className="nav-tab" onClick={handleDownloadPng}>
              PNG
            </button>
          </div>
        </div>
      )}

      <div className="root-chart-svg-container">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgWidth} ${totalHeight}`}
          width={compact ? svgWidth : '100%'}
          style={compact ? undefined : { maxWidth: svgWidth, height: 'auto', display: 'block' }}
          xmlns="http://www.w3.org/2000/svg"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverX(null)}
        >
          <defs>
            <clipPath id={clipIdMain}>
              <rect x={pad.left} y={pad.top} width={plotW} height={mainPlotH} />
            </clipPath>
            {hasRatio && (
              <clipPath id={clipIdRatio}>
                <rect x={pad.left} y={ratioTop} width={plotW} height={ratioPlotH} />
              </clipPath>
            )}
          </defs>

          <rect x={0} y={0} width={svgWidth} height={totalHeight} fill="#ffffff" />

          {!compact && title && (
            <text
              x={pad.left + plotW / 2}
              y={20}
              textAnchor="middle"
              fontSize={13}
              fontWeight={600}
              fill="#24292e"
            >
              {title}
            </text>
          )}

          {/* Grid lines - main panel */}
          {xTicks.map(t => {
            const px = mapX(t);
            return (
              <line
                key={`gx-${t}`}
                x1={px}
                x2={px}
                y1={pad.top}
                y2={pad.top + mainPlotH}
                stroke="#eceff2"
                strokeWidth={1}
              />
            );
          })}
          {yTicks.map(t => {
            const py = mapY(t);
            return (
              <line
                key={`gy-${t}`}
                x1={pad.left}
                x2={pad.left + plotW}
                y1={py}
                y2={py}
                stroke="#eceff2"
                strokeWidth={1}
              />
            );
          })}

          {/* Main plot frame */}
          <rect
            x={pad.left}
            y={pad.top}
            width={plotW}
            height={mainPlotH}
            fill="none"
            stroke="#8b949e"
            strokeWidth={1}
          />

          {/* Main series */}
          <g clipPath={`url(#${clipIdMain})`}>
            {visibleSeries.map(s =>
              s.stepMode ? (
                <path
                  key={s.id}
                  d={renderStepPath(s.points)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={compact ? 1.3 : 1.8}
                  strokeDasharray={s.dashed ? (compact ? '3,2' : '5,3') : undefined}
                />
              ) : (
                <g key={s.id}>
                  {s.points.map((p, idx) => {
                    if (effectiveLogX && p.xHigh <= 0) return null;
                    if (effectiveLogY && p.y <= 0) return null;
                    const cx = mapX(effectiveLogX ? Math.sqrt(Math.max(xMin, p.xLow) * p.xHigh) : p.xCenter);
                    const x1 = mapX(effectiveLogX ? Math.max(xMin, p.xLow) : p.xLow);
                    const x2 = mapX(p.xHigh);
                    const cy = mapY(p.y);
                    const yLo = mapY(Math.max(effectiveLogY ? yMin : -Infinity, p.y - p.eyLow));
                    const yHi = mapY(p.y + p.eyHigh);
                    const dashArray = s.dashed ? (compact ? '2,1.5' : '3,2') : undefined;
                    return (
                      <g key={idx}>
                        <line
                          x1={x1}
                          x2={x2}
                          y1={cy}
                          y2={cy}
                          stroke={s.color}
                          strokeWidth={compact ? 1 : 1.4}
                          strokeOpacity={0.85}
                          strokeDasharray={dashArray}
                        />
                        <line
                          x1={cx}
                          x2={cx}
                          y1={yLo}
                          y2={yHi}
                          stroke={s.color}
                          strokeWidth={compact ? 1 : 1.4}
                          strokeDasharray={dashArray}
                        />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={compact ? 1.8 : 3.2}
                          fill={s.hollow ? '#ffffff' : s.color}
                          stroke={s.hollow ? s.color : undefined}
                          strokeWidth={s.hollow ? (compact ? 1.1 : 1.6) : undefined}
                        />
                      </g>
                    );
                  })}
                </g>
              )
            )}
          </g>

          {/* Hover vertical guide */}
          {hoverInfo && (
            <line
              x1={mapX(effectiveLogX ? Math.sqrt(Math.max(xMin, hoverInfo.xLow) * hoverInfo.xHigh) : hoverInfo.xCenter)}
              x2={mapX(effectiveLogX ? Math.sqrt(Math.max(xMin, hoverInfo.xLow) * hoverInfo.xHigh) : hoverInfo.xCenter)}
              y1={pad.top}
              y2={hasRatio ? ratioTop + ratioPlotH : pad.top + mainPlotH}
              stroke="#0366d6"
              strokeWidth={1}
              strokeDasharray="3,3"
              pointerEvents="none"
            />
          )}

          {/* Y-axis ticks & label */}
          {yTicks.map(t => {
            const py = mapY(t);
            return (
              <g key={`yt-${t}`}>
                <line x1={pad.left - 4} x2={pad.left} y1={py} y2={py} stroke="#586069" strokeWidth={1} />
                <text
                  x={pad.left - 6}
                  y={py + 3}
                  textAnchor="end"
                  fontSize={compact ? 8 : 11}
                  fill="#586069"
                >
                  {formatTick(t)}
                </text>
              </g>
            );
          })}
          {!compact && yLabel && (
            <text
              x={16}
              y={pad.top + mainPlotH / 2}
              textAnchor="middle"
              fontSize={12}
              fontWeight={500}
              fill="#24292e"
              transform={`rotate(-90 16 ${pad.top + mainPlotH / 2})`}
            >
              {yLabel}
            </text>
          )}

          {/* X-axis ticks on main panel (only when no ratio panel) */}
          {!hasRatio &&
            xTicks.map(t => {
              const px = mapX(t);
              return (
                <g key={`xt-${t}`}>
                  <line
                    x1={px}
                    x2={px}
                    y1={pad.top + mainPlotH}
                    y2={pad.top + mainPlotH + 4}
                    stroke="#586069"
                    strokeWidth={1}
                  />
                  <text
                    x={px}
                    y={pad.top + mainPlotH + (compact ? 13 : 16)}
                    textAnchor="middle"
                    fontSize={compact ? 8 : 11}
                    fill="#586069"
                  >
                    {formatTick(t)}
                  </text>
                </g>
              );
            })}
          {!compact && !hasRatio && xLabel && (
            <text
              x={pad.left + plotW / 2}
              y={totalHeight - 8}
              textAnchor="middle"
              fontSize={12}
              fontWeight={500}
              fill="#24292e"
            >
              {xLabel}
            </text>
          )}

          {/* Ratio sub-panel */}
          {hasRatio && (
            <g>
              {xTicks.map(t => {
                const px = mapX(t);
                return (
                  <line
                    key={`rgx-${t}`}
                    x1={px}
                    x2={px}
                    y1={ratioTop}
                    y2={ratioTop + ratioPlotH}
                    stroke="#eceff2"
                    strokeWidth={1}
                  />
                );
              })}
              {rTicks.map(t => {
                const py = mapR(t);
                return (
                  <line
                    key={`rgy-${t}`}
                    x1={pad.left}
                    x2={pad.left + plotW}
                    y1={py}
                    y2={py}
                    stroke="#eceff2"
                    strokeWidth={1}
                  />
                );
              })}

              {/* Reference line at y = 1.0 */}
              {rMin <= 1 && rMax >= 1 && (
                <line
                  x1={pad.left}
                  x2={pad.left + plotW}
                  y1={mapR(1)}
                  y2={mapR(1)}
                  stroke="#586069"
                  strokeWidth={1}
                  strokeDasharray="4,3"
                />
              )}

              <rect
                x={pad.left}
                y={ratioTop}
                width={plotW}
                height={ratioPlotH}
                fill="none"
                stroke="#8b949e"
                strokeWidth={1}
              />

              <g clipPath={`url(#${clipIdRatio})`}>
                {visibleRatioSeries.map(rs => (
                  <g key={rs.id}>
                    {rs.points.map((p, idx) => {
                      if (effectiveLogX && p.xHigh <= 0) return null;
                      const cx = mapX(effectiveLogX ? Math.sqrt(Math.max(xMin, p.xLow) * p.xHigh) : p.xCenter);
                      const x1 = mapX(effectiveLogX ? Math.max(xMin, p.xLow) : p.xLow);
                      const x2 = mapX(p.xHigh);
                      const cy = mapR(p.y);
                      const yLo = mapR(p.y - p.eyLow);
                      const yHi = mapR(p.y + p.eyHigh);
                      return (
                        <g key={idx}>
                          <line x1={x1} x2={x2} y1={cy} y2={cy} stroke={rs.color} strokeWidth={1.2} />
                          <line x1={cx} x2={cx} y1={yLo} y2={yHi} stroke={rs.color} strokeWidth={1.2} />
                          <circle cx={cx} cy={cy} r={2.6} fill={rs.color} />
                        </g>
                      );
                    })}
                  </g>
                ))}
              </g>

              {rTicks.map(t => {
                const py = mapR(t);
                return (
                  <g key={`ryt-${t}`}>
                    <line x1={pad.left - 4} x2={pad.left} y1={py} y2={py} stroke="#586069" strokeWidth={1} />
                    <text x={pad.left - 6} y={py + 3} textAnchor="end" fontSize={10} fill="#586069">
                      {formatTick(t)}
                    </text>
                  </g>
                );
              })}

              <text
                x={16}
                y={ratioTop + ratioPlotH / 2}
                textAnchor="middle"
                fontSize={11}
                fontWeight={500}
                fill="#586069"
                transform={`rotate(-90 16 ${ratioTop + ratioPlotH / 2})`}
              >
                {ratioLabel}
              </text>

              {xTicks.map(t => {
                const px = mapX(t);
                return (
                  <g key={`rxt-${t}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={ratioTop + ratioPlotH}
                      y2={ratioTop + ratioPlotH + 4}
                      stroke="#586069"
                      strokeWidth={1}
                    />
                    <text x={px} y={ratioTop + ratioPlotH + 16} textAnchor="middle" fontSize={11} fill="#586069">
                      {formatTick(t)}
                    </text>
                  </g>
                );
              })}

              {xLabel && (
                <text
                  x={pad.left + plotW / 2}
                  y={totalHeight - 8}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={500}
                  fill="#24292e"
                >
                  {xLabel}
                </text>
              )}
            </g>
          )}
        </svg>

        {!compact && hoverInfo && (() => {
          const hoverXCoord = effectiveLogX
            ? Math.sqrt(Math.max(xMin, hoverInfo.xLow) * hoverInfo.xHigh)
            : hoverInfo.xCenter;
          const alignLeft = mapX(hoverXCoord) > pad.left + plotW / 2;
          return (
          <div className={`root-chart-tooltip ${alignLeft ? 'align-left' : 'align-right'}`}>
            <div className="root-chart-tooltip-header">
              Bin: [{formatTick(hoverInfo.xLow)}, {formatTick(hoverInfo.xHigh)}]
            </div>
            {hoverInfo.mainRows.map(row => (
              <div key={row.id} className="root-chart-tooltip-row">
                {renderLegendSwatch(row)}
                <span className="root-chart-tooltip-label">{row.label}:</span>
                <span className="root-chart-tooltip-val">
                  {row.point
                    ? `${formatValue(row.point.y)} (+${formatValue(row.point.eyHigh)} / −${formatValue(row.point.eyLow)})`
                    : '—'}
                </span>
              </div>
            ))}
            {hoverInfo.ratioRows.length > 0 && (
              <div className="root-chart-tooltip-divider">
                {hoverInfo.ratioRows.map(row => (
                  <div key={row.id} className="root-chart-tooltip-row">
                    <span className="root-legend-swatch" style={{ backgroundColor: row.color }} />
                    <span className="root-chart-tooltip-label">{ratioLabel} ({row.label}):</span>
                    <span className="root-chart-tooltip-val">
                      {row.point
                        ? `${formatValue(row.point.y)} (+${formatValue(row.point.eyHigh)} / −${formatValue(row.point.eyLow)})`
                        : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          );
        })()}
      </div>
    </div>
  );
};

export default RootHistogramChart;
