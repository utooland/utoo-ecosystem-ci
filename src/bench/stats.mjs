export const SUMMARY_METRICS = Object.freeze([
  'wasmInitMs',
  'installMs',
  'devBuildMs',
  'monacoSyncMs',
  'hmrMs',
  'totalMs',
  'cpuTotalMs',
  'cpuUserMs',
  'cpuSysMs',
  'avgCpuPct',
  'peakCpuPct',
  'installCpuMs',
  'devBuildCpuMs',
  'peakPhysFootprintMiB',
  'installPeakPhysMiB',
  'devBuildPeakPhysMiB',
  'peakRssMiB',
  'jsHeapUsedMiB',
  'jsHeapTotalMiB',
  'logicalWritesMiB',
  'installLogicalWritesMiB',
  'devBuildLogicalWritesMiB',
  'diskWriteMiB',
  'diskReadMiB',
  'pageins',
  'profileDiskMiB',
  'opfsFiles',
  'opfsDirs',
  'opfsBytesMiB',
  'storageEstimateMiB',
]);

export function round2(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : null;
}

export function percentile(sortedValues, p) {
  if (!sortedValues.length) return null;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1),
  );
  return sortedValues[idx];
}

export function summarizeMetric(values) {
  const arr = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!arr.length) return null;
  const mean = arr.reduce((sum, v) => sum + v, 0) / arr.length;
  const variance = arr.reduce((sum, v) => sum + (v - mean) ** 2, 0) / arr.length;
  return {
    n: arr.length,
    mean: round2(mean),
    p50: round2(percentile(arr, 50)),
    p90: round2(percentile(arr, 90)),
    p95: round2(percentile(arr, 95)),
    min: round2(arr[0]),
    max: round2(arr[arr.length - 1]),
    stddev: round2(Math.sqrt(variance)),
  };
}

export function summarizeRuns(runs, keys = SUMMARY_METRICS) {
  const summary = {};
  for (const key of keys) {
    summary[key] = summarizeMetric(runs.map((run) => run[key]));
  }
  return summary;
}

export function compareSummaries(baselineSummary, candidateSummary, keys = SUMMARY_METRICS) {
  if (!baselineSummary || !candidateSummary) return null;
  const comparison = {};
  for (const key of keys) {
    const base = baselineSummary[key];
    const cand = candidateSummary[key];
    if (!base || !cand) {
      comparison[key] = null;
      continue;
    }
    const delta = round2(cand.mean - base.mean);
    const pct = base.mean === 0 ? null : round2(((cand.mean - base.mean) / base.mean) * 100);
    const speedup = cand.mean === 0 ? null : round2(base.mean / cand.mean);
    comparison[key] = {
      baselineMean: base.mean,
      candidateMean: cand.mean,
      delta,
      pct,
      speedup,
    };
  }
  return comparison;
}
