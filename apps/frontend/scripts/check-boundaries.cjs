#!/usr/bin/env node
/**
 * Nembus Frontend Architecture Boundary Checker
 * Enforces strict separation between Cloud, POS, and Shared layers without heavy ESLint peer-dep overhead.
 */
const fs = require('fs');
const path = require('path');

const SRC_ROOT = path.resolve(__dirname, '..', 'src');

const CLOUD_ONLY_PREFIXES = [
  'main.cloud.ts',
  'app/app.config.cloud.ts',
  'app/app.routes.cloud.ts',
  'app/shells/cloud/',
  'app/features/tenants/',
  'app/features/organizations/',
  'app/features/user-roles/',
  'app/features/dashboard-store/',
  'app/features/home/',
];

const POS_FORBIDDEN_IMPORTS = [
  /shells\/pos\b/,
  /shells\/mobile\b/,
  /\bwailsjs\b/,
  /^@capacitor\//,
  /mobile-engine\b/,
  /printer-error-modal/,
  /features\/pos-dashboard\b/,
  /features\/pos-dashboard-layout\b/,
  /features\/customers-pos\b/,
  /features\/customer-display\b/,
  /features\/order-receipt\b/,
  /core\/store\/cart\b/,
  /core\/store\/restaurant\b/,
];

const IMPORT_RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      acc.push(full);
    }
  }
  return acc;
}

const violations = [];
const files = walk(SRC_ROOT);

for (const file of files) {
  const rel = path.relative(SRC_ROOT, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');

  // Rule 1: Disallow direct `environment.pos` and `environment.mobile` checks inside src/app/
  if (rel.startsWith('app/') && /\benvironment\.pos\b/.test(content)) {
    violations.push(`[APP_CAPABILITIES] ${rel}: Use AppCapabilitiesService / APP_CAPABILITIES instead of environment.pos`);
  }
  if (rel.startsWith('app/') && /\benvironment\.mobile\b/.test(content)) {
    violations.push(`[APP_CAPABILITIES] ${rel}: Use AppCapabilitiesService / APP_CAPABILITIES instead of environment.mobile`);
  }

  // Extract all static & dynamic import specifiers
  const imports = [];
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content)) !== null) {
    const spec = m[1] || m[2];
    if (spec) imports.push(spec);
  }

  // Rule 2: Cloud-only files must never import POS-only shells, stores, hardware, or wailsjs
  const isCloudFile = CLOUD_ONLY_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? rel.startsWith(prefix) : rel === prefix
  );
  if (isCloudFile) {
    for (const spec of imports) {
      for (const forbidden of POS_FORBIDDEN_IMPORTS) {
        if (forbidden.test(spec)) {
          violations.push(`[CLOUD_BOUNDARY] ${rel}: Cloud module must not import POS-only target "${spec}"`);
        }
      }
    }
    if (/\bwindow\.go\b/.test(content)) {
      violations.push(`[CLOUD_BOUNDARY] ${rel}: Cloud module must not reference Wails window.go bridge`);
    }
  }

  // Rule 3: Shared UI components must not import from shells/
  if (rel.startsWith('app/shared/')) {
    for (const spec of imports) {
      if (/shells\/(pos|cloud|mobile)\b/.test(spec)) {
        violations.push(`[SHARED_BOUNDARY] ${rel}: Shared module must not import shell "${spec}"`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`\nBoundary check failed with ${violations.length} violation(s):\n`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`Boundary check passed (${files.length} TypeScript files scanned, 0 violations).`);
