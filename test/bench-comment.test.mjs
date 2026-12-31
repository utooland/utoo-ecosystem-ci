import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BENCH_COMMENT_HEADER,
  MAX_COMMENT_LENGTH,
  renderBenchComment,
} from '../scripts/render-bench-comment.mjs';

const SAMPLE_SUMMARY = `# @utoo/web Performance Benchmark Report

- **Generated**: 2026-12-31T00:00:00.000Z
- **Mode**: A/B (interleaved) | **Install Modes**: \`cold, warm\`
- **Complete · 4/4 samples recorded**

## Artifact Sizes

| Role | Label | Version | WASM Bytes | Tarball Bytes |
| --- | --- | --- | ---: | ---: |
| Baseline | \`latest\` | 1.5.18 | 34,254,609 | — |
| Candidate | \`PR tarball\` | 0.0.1 | 34,455,578 | 11,000,000 |

## Overview

| Suite | Mode | Install | Total |
| --- | --- | ---: | ---: |
| \`utoo-repl\` | \`cold\` | 27,590 ms → 1,834 ms (-93%) | 42,608 ms → 15,819 ms (-63%) |

## Suite: \`utoo-repl\` [cold]

| Group | Metric | Baseline | Candidate |
| --- | --- | ---: | ---: |
| Timing | Install | 27,590 ms | 1,834 ms |
`;

test('renders concise sticky PR comment with collapsible details', () => {
  const comment = renderBenchComment(SAMPLE_SUMMARY, {
    baseline: '1.5.18',
    candidate: 'PR tarball',
    headSha: 'c49b64810abcdef1234567890',
    runUrl: 'https://github.com/utooland/utoo/actions/runs/123',
    reportArtifact: 'utooweb-bench-report',
  });
  assert.ok(comment.startsWith(BENCH_COMMENT_HEADER));
  assert.match(comment, /Baseline: `1\.5\.18`/);
  assert.match(comment, /Commit: `c49b64810`/);
  assert.match(comment, /## Overview/);
  assert.match(comment, /<details>/);
  assert.match(comment, /## Suite: `utoo-repl` \[cold\]/);
  assert.match(comment, /utooweb-bench-report/);
  assert.doesNotMatch(comment, /^# @utoo\/web Performance Benchmark Report/m);
});

test('truncates oversized detail sections under GitHub comment limits', () => {
  const hugeSummary = `${SAMPLE_SUMMARY}\n${'x'.repeat(MAX_COMMENT_LENGTH + 10_000)}`;
  const comment = renderBenchComment(hugeSummary, {
    baseline: 'latest',
    candidate: 'PR tarball',
  });
  assert.ok(comment.length <= MAX_COMMENT_LENGTH);
  assert.match(comment, /truncated/i);
  assert.match(comment, /<\/details>/);
});

test('reserves the trailing newline when the overview alone reaches the limit', () => {
  const overview = 'x'.repeat(MAX_COMMENT_LENGTH);
  for (const summary of [overview, `${overview}\n## Suite: large`]) {
    const body = renderBenchComment(summary);
    assert.ok(body.length <= MAX_COMMENT_LENGTH);
    assert.ok(body.endsWith('\n'));
  }
});

test('identifies the release comparison and the merge commit actually built', () => {
  const comment = renderBenchComment(SAMPLE_SUMMARY, {
    baseline: 'latest',
    candidate: 'PR tarball',
    headSha: 'a'.repeat(40),
    metadata: { base_sha: 'b'.repeat(40), build_sha: 'c'.repeat(40), build_profile: 'release' },
  });
  assert.match(comment, /PR head: `aaaaaaaaa`/);
  assert.match(comment, /Base: `bbbbbbbbb`/);
  assert.match(comment, /Built: `ccccccccc`/);
  assert.match(comment, /changes since the published release/);
  assert.doesNotMatch(renderBenchComment(SAMPLE_SUMMARY), /PR head|published release/);
});
