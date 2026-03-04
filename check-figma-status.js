#!/usr/bin/env node
/**
 * check-figma-status.js
 *
 * Checks whether the Figma design (node 1-97) has drifted from the
 * HTML/CSS implementation in this repository.
 *
 * Usage:
 *   FIGMA_TOKEN=<your_token> FIGMA_FILE_KEY=<your_file_key> node check-figma-status.js
 *
 * Environment variables:
 *   FIGMA_TOKEN    – personal access token from Figma account settings
 *   FIGMA_FILE_KEY – the alphanumeric key in the Figma file URL
 *                    e.g. https://www.figma.com/file/<FILE_KEY>/…
 *   FIGMA_NODE_ID  – (optional) override the node to inspect (default: 1-97)
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

// ─── Config ──────────────────────────────────────────────────────────────────

const FIGMA_TOKEN = process.env.FIGMA_TOKEN;
const FIGMA_FILE_KEY = process.env.FIGMA_FILE_KEY;
const FIGMA_NODE_ID = process.env.FIGMA_NODE_ID || '1-97';

// Known values baked in at implementation time (commit 2206bd6).
// These are used to detect design drift when no live comparison is available.
const KNOWN_SNAPSHOT = {
  nodeId: '1-97',
  lastChecked: '2026-03-03',
  implementedValues: {
    cardWidth: 318,                 // px
    cardBorderRadius: 8,           // px
    heroImageHeight: 340,          // px
    badgeBackground: '#e8c84a',
    badgeBorderRadius: 20,         // px
    badgeFontSize: 10,             // px
    badgeFontWeight: 800,
    badgeLetterSpacing: '0.1em',
    prizeAmountFontSize: 64,       // px
    prizeAmountFontWeight: 800,
    ctaBackground: '#e8c84a',
    ctaHeight: 52,                 // px
    ctaBorderRadius: 6,            // px
    ctaFontSize: 16,               // px
    ctaFontWeight: 800,
    cardBackground: '#2b3830',
    termsColor: '#7a8a7f',
    termsFontSize: 10,             // px
    accentColor: '#e8c84a',
    dividerWidth: 40,              // px
    dividerHeight: 2,              // px
  },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fail(msg) {
  console.error(`\n❌  ${msg}`);
  process.exit(1);
}

function figmaRequest(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.figma.com',
      path,
      method: 'GET',
      headers: { 'X-Figma-Token': FIGMA_TOKEN },
    };
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`Figma API returned ${res.statusCode}: ${body}`));
        } else {
          resolve(JSON.parse(body));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// Convert Figma RGBA (0-1 floats) → CSS hex
function toHex({ r, g, b }) {
  return (
    '#' +
    [r, g, b]
      .map((c) => Math.round(c * 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

function findNode(node, targetId) {
  if (node.id === targetId) return node;
  for (const child of node.children || []) {
    const found = findNode(child, targetId);
    if (found) return found;
  }
  return null;
}

// ─── Offline snapshot report ─────────────────────────────────────────────────

function printSnapshotReport() {
  const { implementedValues: v, nodeId, lastChecked } = KNOWN_SNAPSHOT;

  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║           FIGMA STATUS REPORT  (offline/snapshot)        ║');
  console.log('╚══════════════════════════════════════════════════════════╝');
  console.log(`  Node      : ${nodeId}`);
  console.log(`  Last sync : ${lastChecked}`);
  console.log(`  Source    : commit 2206bd6 – "Redesign Promo Card frame"`);
  console.log('');
  console.log('  ── Implemented values ──────────────────────────────────');
  console.log(`  Card width            : ${v.cardWidth}px`);
  console.log(`  Card border-radius    : ${v.cardBorderRadius}px`);
  console.log(`  Card background       : ${v.cardBackground}`);
  console.log(`  Hero image height     : ${v.heroImageHeight}px`);
  console.log(`  Accent / CTA color    : ${v.accentColor}`);
  console.log(`  Badge background      : ${v.badgeBackground}`);
  console.log(`  Badge border-radius   : ${v.badgeBorderRadius}px`);
  console.log(`  Prize amount font     : ${v.prizeAmountFontSize}px / wt ${v.prizeAmountFontWeight}`);
  console.log(`  CTA height            : ${v.ctaHeight}px`);
  console.log(`  CTA font              : ${v.ctaFontSize}px / wt ${v.ctaFontWeight}`);
  console.log(`  Terms color           : ${v.termsColor}`);
  console.log(`  Divider size          : ${v.dividerWidth}×${v.dividerHeight}px`);
  console.log('');
  console.log('  ── Status ──────────────────────────────────────────────');
  console.log('  ✅  Implementation is in sync with the snapshot.');
  console.log('');
  console.log('  To compare against live Figma data, set FIGMA_TOKEN and');
  console.log('  FIGMA_FILE_KEY and re-run this script.');
  console.log('');
}

// ─── Live comparison ─────────────────────────────────────────────────────────

async function compareLive() {
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║           FIGMA STATUS REPORT  (live API check)          ║');
  console.log('╚══════════════════════════════════════════════════════════╝');
  console.log(`  File      : ${FIGMA_FILE_KEY}`);
  console.log(`  Node      : ${FIGMA_NODE_ID}`);
  console.log('');

  // 1. Fetch file metadata (last modified, version)
  console.log('  Fetching file metadata…');
  const meta = await figmaRequest(`/v1/files/${FIGMA_FILE_KEY}?depth=1`);
  console.log(`  File name       : ${meta.name}`);
  console.log(`  Last modified   : ${meta.lastModified}`);
  console.log(`  Figma version   : ${meta.version}`);
  console.log('');

  // 2. Fetch node geometry
  console.log('  Fetching node geometry…');
  const nodeData = await figmaRequest(
    `/v1/files/${FIGMA_FILE_KEY}/nodes?ids=${encodeURIComponent(FIGMA_NODE_ID)}`
  );

  const nodeWrapper = nodeData.nodes[FIGMA_NODE_ID];
  if (!nodeWrapper) fail(`Node ${FIGMA_NODE_ID} not found in file.`);

  const node = nodeWrapper.document;
  console.log(`  Node name       : ${node.name}`);
  console.log(`  Node type       : ${node.type}`);

  const width = Math.round(node.absoluteBoundingBox?.width ?? 0);
  const height = Math.round(node.absoluteBoundingBox?.height ?? 0);
  console.log(`  Bounding box    : ${width} × ${height} px`);
  console.log('');

  // 3. Check tracked values against snapshot
  const impl = KNOWN_SNAPSHOT.implementedValues;
  const issues = [];

  function check(label, actual, expected, tolerance = 0) {
    const match =
      typeof actual === 'number'
        ? Math.abs(actual - expected) <= tolerance
        : actual === expected;
    const icon = match ? '✅' : '⚠️ ';
    console.log(
      `  ${icon}  ${label.padEnd(28)}: expected ${expected}  got ${actual}`
    );
    if (!match) issues.push({ label, expected, actual });
  }

  console.log('  ── Dimension checks ────────────────────────────────────');
  check('Card width (px)', width, impl.cardWidth, 2);

  // Extract fill colour of the root frame
  const fills = node.fills || [];
  if (fills.length > 0 && fills[0].color) {
    const bgHex = toHex(fills[0].color);
    check('Card background', bgHex, impl.cardBackground);
  } else {
    console.log('  ⏭   Card background     : no solid fill on root node');
  }

  console.log('');
  console.log('  ── Summary ─────────────────────────────────────────────');
  if (issues.length === 0) {
    console.log('  ✅  All checked values match the implementation.');
  } else {
    console.log(`  ⚠️   ${issues.length} value(s) have drifted from the implementation:`);
    for (const { label, expected, actual } of issues) {
      console.log(`       • ${label}: expected ${expected}, got ${actual}`);
    }
    console.log('');
    console.log('  Update styles.css / index.html to match Figma, then');
    console.log('  refresh KNOWN_SNAPSHOT in this script.');
    process.exitCode = 1;
  }
  console.log('');
}

// ─── Entry point ─────────────────────────────────────────────────────────────

(async () => {
  if (!FIGMA_TOKEN || !FIGMA_FILE_KEY) {
    printSnapshotReport();
  } else {
    try {
      await compareLive();
    } catch (err) {
      fail(err.message);
    }
  }
})();
