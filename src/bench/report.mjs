const KEY_METRICS = [
  { key: 'wasmInitMs', label: 'Pre-install startup', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'installMs', label: 'Install', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'devBuildMs', label: 'Dev First Build', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'monacoSyncMs', label: 'Monaco Type Sync', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'hmrMs', label: 'HMR End-to-End', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'totalMs', label: 'Total Flow', unit: 'ms', group: 'Timing', lowerIsBetter: true },
  { key: 'cpuTotalMs', label: 'Total CPU Time', unit: 'ms', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'cpuUserMs', label: 'User CPU Time', unit: 'ms', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'cpuSysMs', label: 'Kernel Sys CPU Time', unit: 'ms', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'installCpuMs', label: 'Install CPU Time', unit: 'ms', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'devBuildCpuMs', label: 'Dev Build CPU Time', unit: 'ms', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'peakPhysFootprintMiB', label: 'Peak Phys Footprint', unit: 'MiB', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'peakRssMiB', label: 'Peak RSS', unit: 'MiB', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'jsHeapUsedMiB', label: 'JS Heap Used', unit: 'MiB', group: 'CPU & Memory', lowerIsBetter: true },
  { key: 'logicalWritesMiB', label: 'Logical Writes', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'installLogicalWritesMiB', label: 'Install Logical Writes', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'diskWriteMiB', label: 'Physical Disk Write', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'diskReadMiB', label: 'Physical Disk Read', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'profileDiskMiB', label: 'Profile Disk (du)', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'opfsFiles', label: 'OPFS Files', unit: '', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'opfsDirs', label: 'OPFS Dirs', unit: '', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'opfsBytesMiB', label: 'OPFS Logical Size', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
  { key: 'storageEstimateMiB', label: 'Storage Estimate', unit: 'MiB', group: 'Disk & OPFS', lowerIsBetter: true },
];

const OVERVIEW_KEYS = [
  { key: 'installMs', label: 'Install', unit: 'ms' },
  { key: 'devBuildMs', label: 'Dev Build', unit: 'ms' },
  { key: 'hmrMs', label: 'HMR', unit: 'ms' },
  { key: 'totalMs', label: 'Total', unit: 'ms' },
  { key: 'cpuTotalMs', label: 'CPU', unit: 'ms' },
  { key: 'peakPhysFootprintMiB', label: 'Phys Peak', unit: 'MiB' },
  { key: 'logicalWritesMiB', label: 'Log Writes', unit: 'MiB' },
  { key: 'opfsFiles', label: 'OPFS Files', unit: '' },
];

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function reportProgress(report) {
  const { config } = report;
  const isAb = config.mode === 'ab' && Boolean(report.targets.baseline);
  const names = config.suites ?? Object.keys(report.suites);
  const installModes = config.installModes ?? ['cold'];
  let completed = 0;
  let complete = names.length > 0 && installModes.length > 0 && config.rounds > 0;
  // Iterate over the plan so a failure before a suite starts is visible too.
  const suites = names.map(name => {
    const suite = report.suites[name] ?? {};
    const modes = installModes.map(mode => {
      // Version 1 stored cold runs directly on the suite.
      const data = suite.modes?.[mode] ?? (!suite.modes && mode === 'cold' ? suite : {});
      const base = data.baseline?.length ?? 0;
      const cand = data.candidate?.length ?? 0;
      const done = isAb ? Math.min(base, cand) : cand;
      completed += isAb ? base + cand : cand;
      if (cand !== config.rounds || (isAb && base !== config.rounds)) complete = false;
      const counts = isAb ? `Baseline n=${base} · Candidate n=${cand}` : `Candidate n=${cand}`;
      return [mode, { ...data, progress: `Rounds ${done}/${config.rounds} · ${counts}` }];
    });
    return { suite: name, tarballsCached: suite.tarballsCached, modes };
  });
  // Older checkpoints may already contain speedups from a partial round.
  if (!complete) {
    for (const suite of suites) {
      for (const [, data] of suite.modes) data.comparison = null;
    }
  }
  const planned = names.length * installModes.length * config.rounds * (isAb ? 2 : 1);
  const status = `${complete ? 'Complete' : 'INCOMPLETE'} · ${completed}/${planned} samples recorded`;
  return { isAb, suites, complete, status };
}

function fmtNum(value, unit = '') {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return unit ? `${formatted} ${unit}` : formatted;
}

function fmtDelta(cmp) {
  if (!cmp || cmp.pct === null) return '—';
  const sign = cmp.pct > 0 ? '+' : '';
  const speedup = cmp.speedup && cmp.speedup >= 1.05 ? ` (${cmp.speedup.toFixed(2)}×)` : '';
  return `${sign}${cmp.pct.toFixed(1)}%${speedup}`;
}

function formatOverviewCell(modeData, meta, isAb) {
  const b = modeData.baselineSummary?.[meta.key];
  const v = modeData.candidateSummary?.[meta.key];
  if (!isAb) return v ? fmtNum(v.mean, meta.unit) : '—';
  if (!b && !v) return '—';
  const bStr = b ? fmtNum(b.mean, meta.unit) : '—';
  const vStr = v ? fmtNum(v.mean, meta.unit) : '—';
  const cmp = modeData.comparison?.[meta.key];
  const dStr = cmp && cmp.pct !== null ? ` (${cmp.pct > 0 ? '+' : ''}${cmp.pct.toFixed(0)}%)` : '';
  return `${bStr} → ${vStr}${dStr}`;
}

export function renderMarkdown(report) {
  const { isAb, suites, status } = reportProgress(report);
  const modesLabel = report.config.installModes?.join(', ') ?? 'cold';
  const lines = [];
  lines.push('# @utoo/web Performance Benchmark Report');
  lines.push('');
  lines.push(`- **Generated**: ${report.createdAt}`);
  lines.push(`- **Mode**: ${isAb ? 'A/B (interleaved)' : 'Single target'} | **Install Modes**: \`${modesLabel}\``);
  lines.push(`- **${status}**`);
  if (report.config.replCommit) lines.push(`- REPL commit \`${report.config.replCommit}\``);
  lines.push(`- **Storage**: \`${report.config.storage}\` | **Network**: \`${report.config.network}\``);
  lines.push(`- **Host**: ${report.environment.platform}/${report.environment.arch} (${report.environment.cpus} CPUs, ${report.environment.totalMemGiB} GiB RAM, Node ${report.environment.node})`);
  lines.push('');

  lines.push('## Artifact Sizes');
  lines.push('');
  lines.push('| Role | Label | Version | WASM Bytes | Tarball Bytes |');
  lines.push('| --- | --- | --- | ---: | ---: |');
  if (isAb) {
    const b = report.targets.baseline;
    lines.push(`| Baseline | \`${b.label}\` | ${b.version} | ${fmtNum(b.wasmBytes)} | ${fmtNum(b.tarballBytes)} |`);
  }
  const c = report.targets.candidate;
  lines.push(`| Candidate | \`${c.label}\` | ${c.version} | ${fmtNum(c.wasmBytes)} | ${fmtNum(c.tarballBytes)} |`);
  lines.push('');

  lines.push('## Overview');
  lines.push('');
  lines.push(`| Suite | Mode | Samples | ${OVERVIEW_KEYS.map((m) => m.label).join(' | ')} |`);
  lines.push(`| --- | --- | --- | ${OVERVIEW_KEYS.map(() => '---:').join(' | ')} |`);
  for (const suite of suites) {
    for (const [modeName, modeData] of suite.modes) {
      const cells = OVERVIEW_KEYS.map((m) => formatOverviewCell(modeData, m, isAb));
      lines.push(`| \`${suite.suite}\` | \`${modeName}\` | ${modeData.progress} | ${cells.join(' | ')} |`);
    }
  }
  lines.push('');

  for (const suite of suites) {
    for (const [modeName, modeData] of suite.modes) {
      lines.push(`## Suite: \`${suite.suite}\` [${modeName}]`);
      lines.push('');
      lines.push(modeData.progress);
      lines.push('');
      if (isAb) {
        lines.push('| Group | Metric | Baseline Mean (P50 / P90) | Candidate Mean (P50 / P90) | Change |');
        lines.push('| --- | --- | ---: | ---: | ---: |');
        for (const meta of KEY_METRICS) {
          const b = modeData.baselineSummary?.[meta.key];
          const v = modeData.candidateSummary?.[meta.key];
          if (!b && !v) continue;
          const bCell = b ? `${fmtNum(b.mean, meta.unit)} (${fmtNum(b.p50)} / ${fmtNum(b.p90)})` : '—';
          const vCell = v ? `${fmtNum(v.mean, meta.unit)} (${fmtNum(v.p50)} / ${fmtNum(v.p90)})` : '—';
          lines.push(`| ${meta.group} | ${meta.label} | ${bCell} | ${vCell} | ${fmtDelta(modeData.comparison?.[meta.key])} |`);
        }
      } else {
        lines.push('| Group | Metric | Mean | P50 | P90 | Min | Max |');
        lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: |');
        for (const meta of KEY_METRICS) {
          const v = modeData.candidateSummary?.[meta.key];
          if (!v) continue;
          lines.push(`| ${meta.group} | ${meta.label} | ${fmtNum(v.mean, meta.unit)} | ${fmtNum(v.p50)} | ${fmtNum(v.p90)} | ${fmtNum(v.min)} | ${fmtNum(v.max)} |`);
        }
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}

function deltaClass(cmp, lowerIsBetter) {
  if (!cmp || cmp.pct === null || Math.abs(cmp.pct) < 2) return 'neutral';
  const improved = lowerIsBetter ? cmp.pct < 0 : cmp.pct > 0;
  return improved ? 'good' : 'bad';
}

function renderBarRow(meta, base, cand, cmp) {
  if (!base && !cand) return '';
  const maxVal = Math.max(base?.mean ?? 0, cand?.mean ?? 0, 1);
  const bPct = base ? Math.max(2, (base.mean / maxVal) * 100) : 0;
  const cPct = cand ? Math.max(2, (cand.mean / maxVal) * 100) : 0;
  const cls = deltaClass(cmp, meta.lowerIsBetter);
  return `
    <div class="bar-row">
      <div class="bar-label">${escapeHtml(meta.label)}</div>
      <div class="bar-tracks">
        ${base ? `<div class="track"><div class="bar base" style="width:${bPct.toFixed(1)}%"></div><span class="val">${escapeHtml(fmtNum(base.mean, meta.unit))}</span></div>` : ''}
        ${cand ? `<div class="track"><div class="bar cand" style="width:${cPct.toFixed(1)}%"></div><span class="val">${escapeHtml(fmtNum(cand.mean, meta.unit))}</span></div>` : ''}
      </div>
      <div class="bar-delta ${cls}">${escapeHtml(fmtDelta(cmp))}</div>
    </div>`;
}

export function renderHtml(report) {
  const { isAb, suites, complete, status } = reportProgress(report);
  const modesLabel = report.config.installModes?.join(', ') ?? 'cold';

  const overviewRows = [];
  const suiteSections = [];

  for (const suite of suites) {
    for (const [modeName, modeData] of suite.modes) {
      overviewRows.push(
        `<tr><td>${escapeHtml(suite.suite)}</td><td><span class="chip">${escapeHtml(modeName)}</span></td><td>${escapeHtml(modeData.progress)}</td>${OVERVIEW_KEYS.map(
          (m) => `<td class="num">${escapeHtml(formatOverviewCell(modeData, m, isAb))}</td>`,
        ).join('')}</tr>`,
      );

      const heroKeys = ['installMs', 'totalMs', 'cpuTotalMs', 'peakPhysFootprintMiB', 'logicalWritesMiB', 'opfsFiles'];
      const heroBars = KEY_METRICS.filter((m) => heroKeys.includes(m.key))
        .map((m) =>
          renderBarRow(
            m,
            modeData.baselineSummary?.[m.key],
            modeData.candidateSummary?.[m.key],
            modeData.comparison?.[m.key],
          ),
        )
        .join('');

      const tableRows = KEY_METRICS.map((m) => {
        const b = modeData.baselineSummary?.[m.key];
        const v = modeData.candidateSummary?.[m.key];
        if (!b && !v) return '';
        const cmp = modeData.comparison?.[m.key];
        const cls = deltaClass(cmp, m.lowerIsBetter);
        if (isAb) {
          return `<tr>
            <td>${escapeHtml(m.group)}</td>
            <td>${escapeHtml(m.label)}</td>
            <td class="num">${escapeHtml(b ? `${fmtNum(b.mean, m.unit)} (${fmtNum(b.p50)} / ${fmtNum(b.p90)})` : '—')}</td>
            <td class="num">${escapeHtml(v ? `${fmtNum(v.mean, m.unit)} (${fmtNum(v.p50)} / ${fmtNum(v.p90)})` : '—')}</td>
            <td class="num ${cls}">${escapeHtml(fmtDelta(cmp))}</td>
          </tr>`;
        }
        return `<tr>
          <td>${escapeHtml(m.group)}</td>
          <td>${escapeHtml(m.label)}</td>
          <td class="num">${escapeHtml(fmtNum(v.mean, m.unit))}</td>
          <td class="num">${escapeHtml(fmtNum(v.p50))}</td>
          <td class="num">${escapeHtml(fmtNum(v.p90))}</td>
          <td class="num">${escapeHtml(`${fmtNum(v.min)} – ${fmtNum(v.max)}`)}</td>
        </tr>`;
      }).join('');

      const roundRows = (runs, role) =>
        runs
          .map(
            (r, idx) => `<tr>
              <td>${escapeHtml(role)}</td>
              <td class="num">${idx + 1}</td>
              <td class="num">${escapeHtml(fmtNum(r.installMs, 'ms'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.devBuildMs, 'ms'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.hmrMs, 'ms'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.totalMs, 'ms'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.tgzRequests ?? 0))}</td>
              <td class="num">${escapeHtml(fmtNum(r.cpuTotalMs, 'ms'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.peakPhysFootprintMiB, 'MiB'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.logicalWritesMiB, 'MiB'))}</td>
              <td class="num">${escapeHtml(fmtNum(r.profileDiskMiB, 'MiB'))}</td>
            </tr>`,
          )
          .join('');

      suiteSections.push(`<section class="card">
        <div class="suite-head">
          <h2>${escapeHtml(suite.suite)} <span class="chip mode">${escapeHtml(modeName)}</span></h2>
          <span class="chip">${escapeHtml(modeData.progress)}${Number.isFinite(suite.tarballsCached) ? ` · ${suite.tarballsCached} cached tarballs` : ''}</span>
        </div>
        <div class="bars">${heroBars}</div>
        <div class="table-wrap">
          <table>
            <thead>
              ${isAb
                ? '<tr><th>Group</th><th>Metric</th><th class="num">Baseline Mean (P50/P90)</th><th class="num">Candidate Mean (P50/P90)</th><th class="num">Change</th></tr>'
                : '<tr><th>Group</th><th>Metric</th><th class="num">Mean</th><th class="num">P50</th><th class="num">P90</th><th class="num">Min–Max</th></tr>'}
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
        <details>
          <summary>Per-round raw runs</summary>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Target</th><th class="num">#</th><th class="num">Install</th><th class="num">Dev Build</th><th class="num">HMR</th><th class="num">Total</th><th class="num">.tgz Reqs</th><th class="num">CPU</th><th class="num">Phys Peak</th><th class="num">Log Writes</th><th class="num">Disk (du)</th></tr>
              </thead>
              <tbody>
                ${roundRows(modeData.baseline ?? [], 'Baseline')}
                ${roundRows(modeData.candidate ?? [], 'Candidate')}
              </tbody>
            </table>
          </div>
        </details>
      </section>`);
    }
  }

  const kpiParts = [];
  if (isAb) {
    kpiParts.push(`<div class="kpi"><div class="k">Baseline</div><div class="v">${escapeHtml(report.targets.baseline.label)}</div><div class="s">WASM ${escapeHtml(fmtNum(report.targets.baseline.wasmBytes))} B</div></div>`);
  }
  kpiParts.push(`<div class="kpi"><div class="k">Candidate</div><div class="v">${escapeHtml(report.targets.candidate.label)}</div><div class="s">WASM ${escapeHtml(fmtNum(report.targets.candidate.wasmBytes))} B</div></div>`);
  kpiParts.push(`<div class="kpi"><div class="k">Install Modes</div><div class="v">${escapeHtml(modesLabel)}</div><div class="s">${escapeHtml(report.config.storage)} / ${escapeHtml(report.config.network)}</div></div>`);
  kpiParts.push(`<div class="kpi"><div class="k">Host</div><div class="v">${escapeHtml(`${report.environment.platform}/${report.environment.arch}`)}</div><div class="s">${report.environment.cpus} CPUs · ${report.environment.totalMemGiB} GiB RAM</div></div>`);

  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>@utoo/web Performance Benchmark Report</title>
  <style>
    :root { --bg:#0d1117; --card:#161b22; --border:#30363d; --fg:#e6edf3; --muted:#8b949e; --base:#6e7681; --cand:#38bdf8; --good:#3fb950; --bad:#f85149; }
    [data-theme="light"] { --bg:#f6f8fa; --card:#ffffff; --border:#d0d7de; --fg:#1f2328; --muted:#57606a; --base:#8c959f; --cand:#0969da; --good:#1a7f37; --bad:#cf222e; }
    * { box-sizing:border-box; }
    body { margin:0; font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--fg); padding:24px; }
    main { max-width:1280px; margin:0 auto; display:flex; flex-direction:column; gap:20px; }
    header { display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap; }
    h1 { margin:0; font-size:22px; }
    h2 { margin:0; font-size:18px; display:flex; align-items:center; gap:8px; }
    .sub { color:var(--muted); font-size:13px; }
    button { background:var(--card); color:var(--fg); border:1px solid var(--border); border-radius:6px; padding:6px 12px; cursor:pointer; }
    .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:12px; }
    .kpi,.card { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:16px; }
    .kpi .k { color:var(--muted); font-size:12px; text-transform:uppercase; }
    .kpi .v { font-size:16px; font-weight:600; margin:4px 0; word-break:break-all; }
    .kpi .s { color:var(--muted); font-size:12px; }
    .suite-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; gap:12px; flex-wrap:wrap; }
    .chip { font-size:12px; color:var(--muted); border:1px solid var(--border); padding:2px 8px; border-radius:999px; font-weight:500; }
    .chip.mode { color:var(--cand); border-color:var(--cand); }
    .legend { display:flex; gap:16px; font-size:12px; color:var(--muted); }
    .dot { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:6px; vertical-align:middle; }
    .bars { display:flex; flex-direction:column; gap:10px; margin-bottom:16px; }
    .bar-row { display:grid; grid-template-columns:180px 1fr 130px; gap:12px; align-items:center; }
    .bar-label { font-size:13px; color:var(--muted); }
    .bar-tracks { display:flex; flex-direction:column; gap:4px; }
    .track { display:flex; align-items:center; gap:8px; }
    .bar { height:10px; border-radius:4px; min-width:3px; }
    .bar.base { background:var(--base); }
    .bar.cand { background:var(--cand); }
    .val { font-size:12px; color:var(--fg); white-space:nowrap; }
    .bar-delta { text-align:right; font-weight:600; font-size:13px; }
    .good { color:var(--good); }
    .bad { color:var(--bad); }
    .neutral { color:var(--muted); }
    .table-wrap { overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th,td { padding:7px 10px; border-bottom:1px solid var(--border); text-align:left; }
    th { color:var(--muted); font-weight:600; }
    .num { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
    details { margin-top:14px; }
    summary { cursor:pointer; color:var(--muted); font-weight:600; }
    @media (max-width:720px) { .bar-row { grid-template-columns:1fr; } .bar-delta { text-align:left; } }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <h1>@utoo/web Performance Benchmark Report</h1>
        <strong class="${complete ? 'good' : 'bad'}">${escapeHtml(status)}</strong>
        ${report.config.replCommit ? `<div class="sub">REPL commit <code>${escapeHtml(report.config.replCommit)}</code></div>` : ''}
        <div class="sub">${escapeHtml(report.createdAt)} · <span class="legend"><span><i class="dot" style="background:var(--base)"></i>Baseline</span><span><i class="dot" style="background:var(--cand)"></i>Candidate</span></span></div>
      </div>
      <button id="themeToggle" type="button">Toggle Theme</button>
    </header>
    <section class="kpis">${kpiParts.join('')}</section>
    <section class="card">
      <div class="suite-head"><h2>Overview</h2><span class="chip">${escapeHtml(modesLabel)}</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Suite</th><th>Mode</th><th>Samples</th>${OVERVIEW_KEYS.map((m) => `<th class="num">${escapeHtml(m.label)}</th>`).join('')}</tr></thead>
          <tbody>${overviewRows.join('')}</tbody>
        </table>
      </div>
    </section>
    ${suiteSections.join('\n')}
  </main>
  <script>
    document.getElementById('themeToggle').addEventListener('click', () => {
      const root = document.documentElement;
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    });
  </script>
</body>
</html>
`;
}
