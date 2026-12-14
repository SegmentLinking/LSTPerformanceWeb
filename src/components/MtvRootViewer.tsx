import React, { useEffect, useMemo, useState } from 'react';
import {
  CHARGE_LABELS,
  formatMetric,
  formatVariable,
  getEffStem,
  getRecoStem,
  makeNavKey,
  PDGID_LABELS,
  SELECTION_LABELS,
} from '../plotLayout';
import type { ParsedRootSample, PlotSeries } from '../rootPlotData';
import {
  computeCountPoints,
  computeRatioPoints,
  getRootMetricHistograms,
  isLogXVariable,
  SERIES_COLORS,
} from '../rootPlotData';
import RootHistogramChart from './RootHistogramChart';
import type { RatioSeries } from './RootHistogramChart';

interface MtvRootViewerProps {
  prSample: ParsedRootSample;
  refSample: ParsedRootSample | null;
  hasComparison: boolean;
  modeToggle?: React.ReactNode;
}

type RootViewMode = 'comparison' | 'validation';

interface SelectedRootPlot {
  stem: string;
  variable: string;
  pdgid?: number;
}

function getYDomainHint(metric: string): [number, number] | undefined {
  if (metric === 'eff') return [0, 1.05];
  if (metric === 'fakerate' || metric === 'duplrate' || metric === 'fakeorduplrate') {
    return [0, 0.2];
  }
  return undefined;
}

const MtvRootViewer: React.FC<MtvRootViewerProps> = ({
  prSample,
  refSample,
  hasComparison,
  modeToggle,
}) => {
  const [viewMode, setViewMode] = useState<RootViewMode>(
    hasComparison ? 'comparison' : 'validation'
  );
  const [objectType, setObjectType] = useState<string>(
    hasComparison
      ? (prSample.objectTypes[0] ?? 'TC')
      : (prSample.objectTypes.length > 1 ? 'ALL' : (prSample.objectTypes[0] ?? 'TC'))
  );
  const [metric, setMetric] = useState<string>('eff');
  const [selection, setSelection] = useState<string>('base');
  const [charge, setCharge] = useState<number>(0);
  const [detailPlot, setDetailPlot] = useState<SelectedRootPlot | null>(null);

  // Reference object used for navigation lookups when 'ALL' is selected
  const navObject = objectType === 'ALL' ? (prSample.objectTypes[0] ?? 'TC') : objectType;

  // Initialize from URL params when sample changes
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const params = new URLSearchParams(window.location.search);
    const urlDs = params.get('ds') ?? '';
    const resolvedView: RootViewMode =
      hasComparison && urlDs !== 'root_validation' ? 'comparison' : 'validation';
    setViewMode(resolvedView);

    const defaultObj = resolvedView === 'validation' && prSample.objectTypes.length > 1
      ? 'ALL'
      : (prSample.objectTypes[0] ?? 'TC');
    const urlObj = params.get('obj') ?? '';
    const validObjs = prSample.objectTypes.length > 1
      ? ['ALL', ...prSample.objectTypes]
      : prSample.objectTypes;
    const resolvedObj = validObjs.includes(urlObj) ? urlObj : defaultObj;
    setObjectType(resolvedObj);

    const lookupObj = resolvedObj === 'ALL' ? (prSample.objectTypes[0] ?? 'TC') : resolvedObj;
    const metrics = prSample.metricsForObj.get(lookupObj) ?? [];
    const urlMetric = params.get('metric') ?? '';
    const resolvedMetric = metrics.includes(urlMetric) ? urlMetric : (metrics[0] ?? 'eff');
    setMetric(resolvedMetric);

    if (resolvedMetric === 'eff') {
      const sels = prSample.selectionsForObjMetric.get(makeNavKey(lookupObj, 'eff')) ?? [];
      const urlSel = params.get('sel') ?? '';
      const resolvedSel = sels.includes(urlSel) ? urlSel : (sels[0] ?? 'base');
      setSelection(resolvedSel);

      const charges = prSample.chargesForObjMetricSel.get(makeNavKey(lookupObj, 'eff', resolvedSel)) ?? [];
      const urlCharge = parseInt(params.get('charge') ?? '', 10);
      setCharge(charges.includes(urlCharge) ? urlCharge : (charges[0] ?? 0));
    } else {
      setSelection('');
      setCharge(0);
    }

    const urlPlot = params.get('plot') ?? '';
    if (urlPlot) {
      // Try matching efficiency or reco stem
      const parts = urlPlot.split('_');
      if (resolvedMetric === 'eff' && parts.length >= 6 && parts[4] === 'eff') {
        const pdgid = parseInt(parts[2], 10);
        const variable = parts.slice(5).join('_');
        if (!isNaN(pdgid) && variable) {
          setDetailPlot({ stem: urlPlot, variable, pdgid });
        } else {
          setDetailPlot(null);
        }
      } else if (resolvedMetric !== 'eff' && parts.length >= 3) {
        const variable = parts.slice(2).join('_');
        setDetailPlot(variable ? { stem: urlPlot, variable } : null);
      } else {
        setDetailPlot(null);
      }
    } else {
      setDetailPlot(null);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [prSample, hasComparison]);

  // Sync nav state -> URL
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('ds', viewMode === 'comparison' ? 'root_comparison' : 'root_validation');
    url.searchParams.set('obj', objectType);
    url.searchParams.set('metric', metric);
    if (metric === 'eff' && selection) {
      url.searchParams.set('sel', selection);
      url.searchParams.set('charge', String(charge));
    } else {
      url.searchParams.delete('sel');
      url.searchParams.delete('charge');
    }
    if (detailPlot) {
      url.searchParams.set('plot', detailPlot.stem);
    } else {
      url.searchParams.delete('plot');
    }
    url.searchParams.delete('cat');
    url.searchParams.delete('grp');
    window.history.replaceState({}, '', url);
  }, [viewMode, objectType, metric, selection, charge, detailPlot]);

  const metrics = prSample.metricsForObj.get(navObject) ?? [];
  const selections = metric === 'eff'
    ? (prSample.selectionsForObjMetric.get(makeNavKey(navObject, 'eff')) ?? [])
    : [];
  const charges = metric === 'eff' && selection
    ? (prSample.chargesForObjMetricSel.get(makeNavKey(navObject, 'eff', selection)) ?? [])
    : [];

  const handleViewModeChange = (nextMode: RootViewMode) => {
    setViewMode(nextMode);
    if (nextMode === 'comparison' && objectType === 'ALL') {
      setObjectType(prSample.objectTypes[0] ?? 'TC');
    } else if (nextMode === 'validation' && prSample.objectTypes.length > 1) {
      setObjectType('ALL');
    }
    setDetailPlot(null);
  };

  const handleObjectChange = (obj: string) => {
    setObjectType(obj);
    const lookupObj = obj === 'ALL' ? (prSample.objectTypes[0] ?? 'TC') : obj;
    const availMetrics = prSample.metricsForObj.get(lookupObj) ?? [];
    if (!availMetrics.includes(metric)) {
      const firstM = availMetrics[0] ?? 'eff';
      setMetric(firstM);
      if (firstM === 'eff') {
        const sels = prSample.selectionsForObjMetric.get(makeNavKey(lookupObj, 'eff')) ?? [];
        const firstSel = sels[0] ?? 'base';
        setSelection(firstSel);
        const chs = prSample.chargesForObjMetricSel.get(makeNavKey(lookupObj, 'eff', firstSel)) ?? [];
        setCharge(chs[0] ?? 0);
      }
    }
    setDetailPlot(null);
  };

  const handleMetricChange = (m: string) => {
    setMetric(m);
    if (m === 'eff') {
      const sels = prSample.selectionsForObjMetric.get(makeNavKey(navObject, 'eff')) ?? [];
      const firstSel = sels.includes(selection) ? selection : (sels[0] ?? 'base');
      setSelection(firstSel);
      const chs = prSample.chargesForObjMetricSel.get(makeNavKey(navObject, 'eff', firstSel)) ?? [];
      setCharge(chs.includes(charge) ? charge : (chs[0] ?? 0));
    }
    setDetailPlot(null);
  };

  const handleSelectionChange = (sel: string) => {
    setSelection(sel);
    const chs = prSample.chargesForObjMetricSel.get(makeNavKey(navObject, 'eff', sel)) ?? [];
    setCharge(chs.includes(charge) ? charge : (chs[0] ?? 0));
    setDetailPlot(null);
  };

  const buildPlotData = (variable: string, pdgid?: number): {
    mainSeries: PlotSeries[];
    ratioSeries: RatioSeries[];
    ratioLabel: string;
    numSeries: PlotSeries[];
    denSeries: PlotSeries[];
  } => {
    const queryBase = {
      metric,
      variable,
      selection: metric === 'eff' ? selection : undefined,
      pdgid: metric === 'eff' ? pdgid : undefined,
      charge: metric === 'eff' ? charge : undefined,
    };

    if (viewMode === 'comparison' && refSample) {
      if (objectType === 'ALL') {
        const mainSeries: PlotSeries[] = [];
        const ratioSeries: RatioSeries[] = [];
        const numSeries: PlotSeries[] = [];
        const refDenEntries: { obj: string; color: string; den: NonNullable<ReturnType<typeof getRootMetricHistograms>['den']> }[] = [];
        const prDenEntries: { obj: string; color: string; den: NonNullable<ReturnType<typeof getRootMetricHistograms>['den']> }[] = [];
        const refDenSeen = new Set<string>();
        const prDenSeen = new Set<string>();

        prSample.objectTypes.forEach((obj, idx) => {
          const color = SERIES_COLORS[idx % SERIES_COLORS.length];
          const prRes = getRootMetricHistograms(prSample, { objectType: obj, ...queryBase });
          const refRes = getRootMetricHistograms(refSample, { objectType: obj, ...queryBase });

          if (refRes.points.length > 0) {
            mainSeries.push({
              id: `${obj}-ref`,
              label: `${obj} (Ref)`,
              color,
              points: refRes.points,
              dashed: true,
              hollow: true,
            });
          }
          if (prRes.points.length > 0) {
            mainSeries.push({
              id: `${obj}-pr`,
              label: `${obj} (PR)`,
              color,
              points: prRes.points,
            });
          }

          if (prRes.points.length > 0 && refRes.points.length > 0) {
            const rPts = computeRatioPoints(prRes.points, refRes.points);
            if (rPts.length > 0) {
              ratioSeries.push({
                id: obj,
                label: obj,
                color,
                points: rPts,
                linkedSeriesIds: [`${obj}-pr`, `${obj}-ref`],
              });
            }
          }

          if (refRes.num) {
            numSeries.push({
              id: `${obj}-ref-num`,
              label: `${obj} (Ref)`,
              color,
              points: computeCountPoints(refRes.num),
              stepMode: true,
              dashed: true,
            });
          }
          if (prRes.num) {
            numSeries.push({
              id: `${obj}-pr-num`,
              label: `${obj} (PR)`,
              color,
              points: computeCountPoints(prRes.num),
              stepMode: true,
            });
          }

          if (refRes.den && !refDenSeen.has(refRes.den.name)) {
            refDenSeen.add(refRes.den.name);
            refDenEntries.push({ obj, color, den: refRes.den });
          }
          if (prRes.den && !prDenSeen.has(prRes.den.name)) {
            prDenSeen.add(prRes.den.name);
            prDenEntries.push({ obj, color, den: prRes.den });
          }
        });

        const denSeries: PlotSeries[] = [];
        const isSharedRefDen = refDenEntries.length === 1 && prSample.objectTypes.length > 1;
        const isSharedPrDen = prDenEntries.length === 1 && prSample.objectTypes.length > 1;

        if (isSharedRefDen && isSharedPrDen) {
          denSeries.push({
            id: `${refDenEntries[0].obj}-ref-den`,
            label: 'Shared Denom (Ref)',
            color: refDenEntries[0].color,
            points: computeCountPoints(refDenEntries[0].den),
            stepMode: true,
            dashed: true,
          });
          denSeries.push({
            id: `${prDenEntries[0].obj}-pr-den`,
            label: 'Shared Denom (PR)',
            color: prDenEntries[0].color,
            points: computeCountPoints(prDenEntries[0].den),
            stepMode: true,
          });
        } else {
          const maxLen = Math.max(refDenEntries.length, prDenEntries.length);
          for (let i = 0; i < maxLen; i++) {
            const refEntry = refDenEntries[i];
            if (refEntry) {
              denSeries.push({
                id: `${refEntry.obj}-ref-den`,
                label: isSharedRefDen ? 'Shared Denom (Ref)' : `${refEntry.obj} (Ref)`,
                color: refEntry.color,
                points: computeCountPoints(refEntry.den),
                stepMode: true,
                dashed: true,
              });
            }
            const prEntry = prDenEntries[i];
            if (prEntry) {
              denSeries.push({
                id: `${prEntry.obj}-pr-den`,
                label: isSharedPrDen ? 'Shared Denom (PR)' : `${prEntry.obj} (PR)`,
                color: prEntry.color,
                points: computeCountPoints(prEntry.den),
                stepMode: true,
              });
            }
          }
        }

        return { mainSeries, ratioSeries, ratioLabel: 'PR / Ref', numSeries, denSeries };
      }

      const obj = objectType;
      const prRes = getRootMetricHistograms(prSample, { objectType: obj, ...queryBase });
      const refRes = getRootMetricHistograms(refSample, { objectType: obj, ...queryBase });

      const mainSeries: PlotSeries[] = [];
      const numSeries: PlotSeries[] = [];
      const denSeries: PlotSeries[] = [];

      if (refRes.points.length > 0) {
        mainSeries.push({
          id: 'ref',
          label: refSample.label,
          color: SERIES_COLORS[0],
          points: refRes.points,
        });
      }
      if (prRes.points.length > 0) {
        mainSeries.push({
          id: 'pr',
          label: prSample.label,
          color: SERIES_COLORS[1],
          points: prRes.points,
        });
      }

      if (refRes.num) {
        numSeries.push({
          id: 'ref-num',
          label: refSample.label,
          color: SERIES_COLORS[0],
          points: computeCountPoints(refRes.num),
          stepMode: true,
        });
      }
      if (prRes.num) {
        numSeries.push({
          id: 'pr-num',
          label: prSample.label,
          color: SERIES_COLORS[1],
          points: computeCountPoints(prRes.num),
          stepMode: true,
        });
      }

      if (refRes.den) {
        denSeries.push({
          id: 'ref-den',
          label: refSample.label,
          color: SERIES_COLORS[0],
          points: computeCountPoints(refRes.den),
          stepMode: true,
        });
      }
      if (prRes.den) {
        denSeries.push({
          id: 'pr-den',
          label: prSample.label,
          color: SERIES_COLORS[1],
          points: computeCountPoints(prRes.den),
          stepMode: true,
        });
      }

      const ratioPoints =
        prRes.points.length > 0 && refRes.points.length > 0
          ? computeRatioPoints(prRes.points, refRes.points)
          : [];

      const ratioSeries: RatioSeries[] =
        ratioPoints.length > 0
          ? [{ id: 'pr', label: 'PR / Ref', color: SERIES_COLORS[1], points: ratioPoints, linkedSeriesIds: ['pr', 'ref'] }]
          : [];

      return { mainSeries, ratioSeries, ratioLabel: 'PR / Ref', numSeries, denSeries };
    }

    // Validation mode: either all objects overlaid or a single object
    const targetObjects = objectType === 'ALL' ? prSample.objectTypes : [objectType];
    const mainSeries: PlotSeries[] = [];
    const numSeries: PlotSeries[] = [];
    const denSeries: PlotSeries[] = [];
    const denSeen = new Set<string>();

    targetObjects.forEach((obj, idx) => {
      const res = getRootMetricHistograms(prSample, { objectType: obj, ...queryBase });
      const color = SERIES_COLORS[idx % SERIES_COLORS.length];
      if (res.points.length > 0) {
        mainSeries.push({
          id: obj,
          label: obj,
          color,
          points: res.points,
        });
      }
      if (res.num) {
        numSeries.push({
          id: `${obj}-num`,
          label: obj,
          color,
          points: computeCountPoints(res.num),
          stepMode: true,
        });
      }
      if (res.den && !denSeen.has(res.den.name)) {
        denSeen.add(res.den.name);
        denSeries.push({
          id: `${obj}-den`,
          label: res.den.name.includes('Root__TC_') && targetObjects.length > 1 ? 'Shared Denom (TC)' : obj,
          color,
          points: computeCountPoints(res.den),
          stepMode: true,
        });
      }
    });

    // Ratio vs TC when overlaying multiple objects
    const ratioSeries: RatioSeries[] = [];
    if (mainSeries.length > 1) {
      const tcSeries = mainSeries.find(s => s.id === 'TC') ?? mainSeries[0];
      for (const s of mainSeries) {
        if (s.id === tcSeries.id) continue;
        const rPts = computeRatioPoints(s.points, tcSeries.points);
        if (rPts.length > 0) {
          ratioSeries.push({
            id: s.id,
            label: `${s.label} / ${tcSeries.label}`,
            color: s.color,
            points: rPts,
          });
        }
      }
    }

    return {
      mainSeries,
      ratioSeries,
      ratioLabel: 'Obj / TC',
      numSeries,
      denSeries,
    };
  };

  const pdgids = useMemo(() => {
    if (metric !== 'eff') return [];
    return prSample.pdgidsForObjMetricSelCharge.get(makeNavKey(navObject, 'eff', selection, charge)) ?? [];
  }, [prSample, navObject, metric, selection, charge]);

  const recoVariables = useMemo(() => {
    if (metric === 'eff') return [];
    return prSample.variablesForNav.get(makeNavKey(navObject, metric)) ?? [];
  }, [prSample, navObject, metric]);

  const makeDetailTitle = (plot: SelectedRootPlot): string => {
    const objTitle = objectType === 'ALL' ? 'All Objects' : objectType;
    const metricLabel = formatMetric(metric);
    const varLabel = formatVariable(plot.variable);
    if (metric === 'eff') {
      const pdgLabel = plot.pdgid !== undefined ? (PDGID_LABELS[plot.pdgid] ?? String(plot.pdgid)) : '';
      const selLabel = SELECTION_LABELS[selection] ?? selection;
      const chLabel = CHARGE_LABELS[charge] ?? String(charge);
      return `${objTitle} ${metricLabel} — ${varLabel} | ${pdgLabel}, ${selLabel}, charge: ${chLabel}`;
    }
    return `${objTitle} ${metricLabel} — ${varLabel}`;
  };

  if (detailPlot) {
    const { mainSeries, ratioSeries, ratioLabel, numSeries, denSeries } = buildPlotData(
      detailPlot.variable,
      detailPlot.pdgid
    );
    const logXDefault = isLogXVariable(detailPlot.variable);
    const xLabel = formatVariable(detailPlot.variable);
    const yLabel = formatMetric(metric);

    return (
      <div className="plot-detail-container">
        <button className="plot-detail-back" onClick={() => setDetailPlot(null)}>
          ← Back to summary
        </button>
        <h2 className="plot-detail-title">{makeDetailTitle(detailPlot)}</h2>

        <div className="plot-detail-section">
          <p className="plot-detail-section-label">{yLabel}</p>
          <RootHistogramChart
            series={mainSeries}
            ratioSeries={ratioSeries}
            ratioLabel={ratioLabel}
            xLabel={xLabel}
            yLabel={yLabel}
            defaultLogX={logXDefault}
            yDomainHint={getYDomainHint(metric)}
            downloadName={detailPlot.stem}
          />
        </div>

        {numSeries.length > 0 && (
          <div className="plot-detail-section">
            <p className="plot-detail-section-label">Numerator Distribution</p>
            <RootHistogramChart
              series={numSeries}
              xLabel={xLabel}
              yLabel="Numerator"
              defaultLogX={logXDefault}
              height={260}
              downloadName={`${detailPlot.stem}_num`}
            />
          </div>
        )}

        {denSeries.length > 0 && (
          <div className="plot-detail-section">
            <p className="plot-detail-section-label">Denominator Distribution</p>
            <RootHistogramChart
              series={denSeries}
              xLabel={xLabel}
              yLabel="Denominator"
              defaultLogX={logXDefault}
              height={260}
              downloadName={`${detailPlot.stem}_den`}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="plot-viewer">
      <div className="nav-bar">
        {modeToggle}

        {hasComparison && (
          <div className="nav-group">
            <span className="nav-label">View:</span>
            <div className="nav-tabs">
              <button
                className={`nav-tab ${viewMode === 'comparison' ? 'active' : ''}`}
                onClick={() => handleViewModeChange('comparison')}
              >
                Comparison (PR vs Ref)
              </button>
              <button
                className={`nav-tab ${viewMode === 'validation' ? 'active' : ''}`}
                onClick={() => handleViewModeChange('validation')}
              >
                Validation (PR Objects)
              </button>
            </div>
          </div>
        )}

        <div className="nav-group">
          <span className="nav-label">Object:</span>
          <div className="nav-tabs">
            {prSample.objectTypes.length > 1 && (
              <button
                className={`nav-tab ${objectType === 'ALL' ? 'active' : ''}`}
                onClick={() => handleObjectChange('ALL')}
              >
                All
              </button>
            )}
            {prSample.objectTypes.map(obj => (
              <button
                key={obj}
                className={`nav-tab ${objectType === obj ? 'active' : ''}`}
                onClick={() => handleObjectChange(obj)}
              >
                {obj}
              </button>
            ))}
          </div>
        </div>

        {metrics.length > 0 && (
          <div className="nav-group">
            <span className="nav-label">Metric:</span>
            <div className="nav-tabs">
              {metrics.map(m => (
                <button
                  key={m}
                  className={`nav-tab ${metric === m ? 'active' : ''}`}
                  onClick={() => handleMetricChange(m)}
                >
                  {formatMetric(m)}
                </button>
              ))}
            </div>
          </div>
        )}

        {metric === 'eff' && selections.length > 1 && (
          <div className="nav-group">
            <span className="nav-label">Selection:</span>
            <select
              className="nav-select"
              value={selection}
              onChange={e => handleSelectionChange(e.target.value)}
            >
              {selections.map(sel => (
                <option key={sel} value={sel}>
                  {SELECTION_LABELS[sel] ?? sel}
                </option>
              ))}
            </select>
          </div>
        )}

        {metric === 'eff' && charges.length > 1 && (
          <div className="nav-group">
            <span className="nav-label">Charge:</span>
            <div className="nav-tabs">
              {charges.map(ch => (
                <button
                  key={ch}
                  className={`nav-tab ${charge === ch ? 'active' : ''}`}
                  onClick={() => { setCharge(ch); setDetailPlot(null); }}
                >
                  {CHARGE_LABELS[ch] ?? String(ch)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {!hasComparison && (
        <div className="root-info-banner">
          Interactive Validation mode ({prSample.label}). This archive contains only the PR ROOT file — no reference ROOT file is available for PR-vs-Master comparison.
        </div>
      )}

      <div className="plot-grid-container">
        {metric === 'eff' ? (
          pdgids.map(pdgid => {
            const variables =
              prSample.variablesForNav.get(makeNavKey(navObject, 'eff', selection, charge, pdgid)) ?? [];
            return (
              <div key={pdgid} className="plot-section">
                {pdgids.length > 1 && (
                  <h3 className="plot-section-header">
                    {PDGID_LABELS[pdgid] ?? String(pdgid)}
                  </h3>
                )}
                <div className="plot-section-grid">
                  {variables.map(variable => {
                    const { mainSeries } = buildPlotData(variable, pdgid);
                    if (mainSeries.length === 0) return null;
                    const stem = getEffStem(
                      objectType === 'ALL' ? navObject : objectType,
                      selection,
                      pdgid,
                      charge,
                      variable
                    );
                    return (
                      <div
                        key={stem}
                        className="plot-thumbnail"
                        onClick={() => setDetailPlot({ stem, variable, pdgid })}
                      >
                        <div className="thumbnail-pdf">
                          <RootHistogramChart
                            series={mainSeries}
                            defaultLogX={isLogXVariable(variable)}
                            yDomainHint={getYDomainHint(metric)}
                            compact
                          />
                        </div>
                        <span className="thumbnail-label">{formatVariable(variable)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        ) : (
          <div className="plot-section">
            <div className="plot-section-grid">
              {recoVariables.map(variable => {
                const { mainSeries } = buildPlotData(variable);
                if (mainSeries.length === 0) return null;
                const stem = getRecoStem(
                  objectType === 'ALL' ? navObject : objectType,
                  metric,
                  variable
                );
                return (
                  <div
                    key={stem}
                    className="plot-thumbnail"
                    onClick={() => setDetailPlot({ stem, variable })}
                  >
                    <div className="thumbnail-pdf">
                      <RootHistogramChart
                        series={mainSeries}
                        defaultLogX={isLogXVariable(variable)}
                        yDomainHint={getYDomainHint(metric)}
                        compact
                      />
                    </div>
                    <span className="thumbnail-label">{formatVariable(variable)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MtvRootViewer;
