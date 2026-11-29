#!/usr/bin/env node
/**
 * GeoSketch AI — Batch Geometry Benchmark Runner (NTQ TECH)
 * Usage:
 *   npm run benchmark
 *   npm run benchmark -- path/to/your-50-problems.txt
 *
 * Splits a text/markdown file of Vietnamese geometry problems (separated by "---" or "Bài N." / "Câu N."),
 * runs parseProblemOffline + evaluateScene + collectPlanIssues (missing points + mathematical assertions)
 * on EVERY problem in < 1s, and prints a clean Pass/Fail summary report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const rootDir = process.cwd();
const inputArg = process.argv[2] || path.join(rootDir, 'scripts', 'sample-batch.txt');
const resolvedFile = path.isAbsolute(inputArg) ? inputArg : path.resolve(rootDir, inputArg);

if (!fs.existsSync(resolvedFile)) {
  console.error(`[Benchmark] Khong tim thay file de bai: ${resolvedFile}`);
  process.exit(1);
}

// Bundle parser entry on the fly using Vite's built-in esbuild (zero extra dependencies)
const tmpBundle = path.join(rootDir, 'node_modules', '.cache', 'geosketch-benchmark-bundle.mjs');
fs.mkdirSync(path.dirname(tmpBundle), { recursive: true });

await build({
  stdin: {
    contents: `
      export { parseProblemOffline, findMissingHypothesisPoints, verifyGeometricAssertions } from './src/parser/offlineParser.ts';
      export { collectPlanIssues } from './src/parser/geminiService.ts';
    `,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmpBundle,
  external: ['jszip', 'pdfjs-dist', 'tesseract.js'],
});

const { parseProblemOffline, collectPlanIssues } = await import(pathToFileURL(tmpBundle).href);

const rawText = fs.readFileSync(resolvedFile, 'utf8');

function splitProblems(content) {
  if (/^\s*---\s*$/m.test(content)) {
    return content
      .split(/^\s*---\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const chunks = content
    .split(/(?=(?:^|\n)\s*(?:Bài|Câu)\s+\d+\s*[.:])/gi)
    .map((s) => s.trim())
    .filter(Boolean);
  return chunks.length > 0 ? chunks : [content.trim()].filter(Boolean);
}

const problems = splitProblems(rawText);
let passed = 0;
const failures = [];

const t0 = Date.now();
console.log(`\n=== GeoSketch AI Batch Benchmark (${problems.length} bai) ===`);
console.log(`File: ${resolvedFile}\n`);

problems.forEach((prob, idx) => {
  const title = prob.split('\n')[0].slice(0, 72);
  const plan = parseProblemOffline(prob);
  const issues = collectPlanIssues(plan, prob);
  const ptCount =
    plan.dimension === '2d'
      ? plan.objects2d.filter((o) => o.type === 'point').length
      : plan.objects3d.filter((o) => o.type === 'point3d').length;

  if (issues.length === 0 && plan.steps.length > 0) {
    passed++;
    console.log(`[PASS] #${idx + 1} (${plan.dimension.toUpperCase()}, ${ptCount} diem, ${plan.steps.length} buoc) - ${title}`);
  } else {
    failures.push({ index: idx + 1, title, issues, ptCount, dim: plan.dimension });
    console.log(`[FAIL] #${idx + 1} (${plan.dimension.toUpperCase()}, ${ptCount} diem) - ${title}`);
    for (const iss of issues) {
      console.log(`       -> ${iss}`);
    }
  }
});

const elapsed = Date.now() - t0;
const rate = problems.length > 0 ? ((passed / problems.length) * 100).toFixed(1) : '0.0';
console.log(`\n--------------------------------------------------`);
console.log(`KET QUA: ${passed}/${problems.length} DAT (${rate}%) | Thoi gian: ${elapsed}ms`);
console.log(`--------------------------------------------------\n`);

if (failures.length > 0) {
  process.exitCode = 1;
}
