#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.log('Usage: node scripts/security-audit.mjs <dir1> [dir2 ...]');
  process.exit(1);
}

const distAudit = pathToFileURL(path.resolve(import.meta.dirname, '..', 'dist', 'security', 'audit.js')).href;
const { scanDirectory } = await import(distAudit);

let anyFailed = false;
for (const target of targets) {
  const report = scanDirectory(target);
  console.log(`\n=== SECURITY AUDIT: ${report.target} ===`);
  console.log(
    `Files scanned: ${report.filesScanned} | Critical: ${report.summary.critical} | Warn: ${report.summary.warn} | Info: ${report.summary.info} | Status: ${report.passed ? 'PASS' : 'FAIL'}`
  );
  for (const f of report.findings) {
    if (f.severity === 'info' && !process.env.VERBOSE) continue;
    console.log(`  [${f.severity.toUpperCase()}] ${f.rule} -> ${f.file}:${f.line} | ${f.snippet}`);
  }
  if (!report.passed) anyFailed = true;
}

process.exit(anyFailed ? 1 : 0);
