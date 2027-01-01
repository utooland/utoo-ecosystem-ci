import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const BENCH_COMMENT_HEADER = '<!-- utooweb-bench-report -->';
export const MAX_COMMENT_LENGTH = 60_000;

export function parseRenderArgs(argv) {
  const options = {
    summary: null,
    out: null,
    runUrl: null,
    headSha: null,
    baseline: null,
    candidate: null,
    reportArtifact: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Option ${arg} requires a value`);
    }
    i += 1;
    switch (arg) {
      case '--summary': options.summary = value; break;
      case '--out': options.out = value; break;
      case '--run-url': options.runUrl = value; break;
      case '--head-sha': options.headSha = value; break;
      case '--metadata': options.metadataPath = value; break;
      case '--baseline': options.baseline = value; break;
      case '--candidate': options.candidate = value; break;
      case '--report-artifact': options.reportArtifact = value; break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

export function renderBenchComment(summaryMarkdown, meta = {}) {
  const trimmed = String(summaryMarkdown ?? '').trim();
  const shortSha = meta.headSha ? String(meta.headSha).slice(0, 9) : null;
  const splitIdx = trimmed.search(/^## Suite: /m);
  const overviewPart = splitIdx === -1 ? trimmed : trimmed.slice(0, splitIdx).trim();
  const detailPart = splitIdx === -1 ? '' : trimmed.slice(splitIdx).trim();

  const headerLines = [
    BENCH_COMMENT_HEADER,
    '## @utoo/web Performance Benchmark',
  ];
  const infoParts = [];
  if (meta.baseline) infoParts.push(`Baseline: \`${meta.baseline}\``);
  if (meta.candidate) infoParts.push(`Candidate: \`${meta.candidate}\``);
  const { base_sha: base, build_sha: built, build_profile: profile } = meta.metadata ?? {};
  const isReleaseBuild = profile === 'release' && [base, built].every(
    sha => typeof sha === 'string' && /^[a-f0-9]{40}$/i.test(sha),
  );
  if (shortSha) infoParts.push(`${isReleaseBuild ? 'PR head' : 'Commit'}: \`${shortSha}\``);
  if (infoParts.length > 0) {
    headerLines.push('', infoParts.join(' · '));
  }
  if (isReleaseBuild) {
    headerLines.push(
      '',
      `Base: \`${base.slice(0, 9)}\` · Built: \`${built.slice(0, 9)}\` (release profile)`,
      '',
      'This comparison includes all changes since the published release. It does not isolate this PR.',
    );
  }
  if (meta.runUrl) {
    const artifactNote = meta.reportArtifact
      ? ` (download \`${meta.reportArtifact}\` for interactive \`report.html\` and raw \`results.json\`)`
      : '';
    headerLines.push('', `Workflow run: ${meta.runUrl}${artifactNote}`);
  }

  // Strip the standalone report title when wrapped inside the PR comment heading.
  const normalizedOverview = overviewPart.replace(/^# @utoo\/web Performance Benchmark Report\s*\n+/, '');
  const baseBody = `${headerLines.join('\n')}\n\n${normalizedOverview}`.trim();

  const overviewOnly = `${baseBody.slice(0, MAX_COMMENT_LENGTH - 1)}\n`;
  if (!detailPart) return overviewOnly;

  const withDetails = `${baseBody}\n\n<details>\n<summary>Detailed metrics (P50/P90, CPU, memory, I/O, OPFS)</summary>\n\n${detailPart}\n\n</details>\n`;
  if (withDetails.length <= MAX_COMMENT_LENGTH) {
    return withDetails;
  }

  const suffix = '\n\n> Detailed tables were truncated to fit GitHub comment limits. Download the workflow artifact for full `summary.md`, `report.html`, and `results.json`.\n\n</details>\n';
  const openTag = '\n\n<details>\n<summary>Detailed metrics (truncated)</summary>\n\n';
  const available = MAX_COMMENT_LENGTH - baseBody.length - openTag.length - suffix.length;
  if (available <= 0) return overviewOnly;
  return `${baseBody}${openTag}${detailPart.slice(0, available)}${suffix}`;
}

export function main(argv = process.argv.slice(2)) {
  const options = parseRenderArgs(argv);
  if (!options.summary) {
    throw new Error('Missing required --summary <path>');
  }
  if (!fs.existsSync(options.summary)) {
    throw new Error(`Summary markdown does not exist: ${options.summary}`);
  }
  const summaryMarkdown = fs.readFileSync(options.summary, 'utf8');
  if (options.metadataPath) {
    options.metadata = JSON.parse(fs.readFileSync(options.metadataPath, 'utf8'));
  }
  const rendered = renderBenchComment(summaryMarkdown, options);
  if (options.out) {
    fs.mkdirSync(path.dirname(options.out), { recursive: true });
    fs.writeFileSync(options.out, rendered);
  } else {
    process.stdout.write(rendered);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
