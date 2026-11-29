import { deriveClientState } from './client-state.js';
/**
 * apps/checkout/app.js
 * Checkout explorer UI.
 *
 * Keyboard:
 *   Space  — run broken (first press) / replay fixed (second press)
 *   R      — reset
 *   F      — find a failure (scan)
 */

import { adapter } from './adapter.js';
import { scanAll } from '../../core/explorer.js';
import { toFixture, encodeURL, decodeURL } from '../../core/fixture.js';
import { renderTimeline, wireReplay } from '../../core/replay-ui.js';

// ---------------------------------------------------------------------------
// DOM refs
// ---------------------------------------------------------------------------
const btnBroken    = document.getElementById('btn-broken');
const btnFixed     = document.getElementById('btn-fixed');
const btnReset     = document.getElementById('btn-reset');
const btnScan      = document.getElementById('btn-scan');
const btnUse       = document.getElementById('btn-use-reproducer');
const btnShare     = document.getElementById('btn-share');
const scanSummary  = document.getElementById('scan-summary');
const outcomeBadge = document.getElementById('outcome');
const urlWarning   = document.getElementById('url-warning');
const compPanel    = document.getElementById('comparison');
const cmpBody      = document.getElementById('cmp-body');

const pAckMode       = document.getElementById('p-ackMode');
const pAckDelay      = document.getElementById('p-ackDelay');
const pAckDelayVal   = document.getElementById('p-ackDelay-val');
const pRetryDeadline = document.getElementById('p-retryDeadline');
const pgAckDelay     = document.getElementById('pg-ackDelay');

const csStatus    = document.getElementById('cs-status');
const csKey       = document.getElementById('cs-key');
const csAttempts  = document.getElementById('cs-attempts');
const csConfirmed = document.getElementById('cs-confirmed');
const ssCount     = document.getElementById('ss-count');
const ssIds       = document.getElementById('ss-ids');
const ssIdem      = document.getElementById('ss-idem');
const timelineEl  = document.getElementById('timeline');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let lastReproducer = null;
let lastBrokenResult = null;
let runParams = null;
let lastFixedResult  = null;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------------------
// Parameter helpers
// ---------------------------------------------------------------------------
function readParams() {
  return {
    ackMode:       pAckMode.value,
    ackDelay:      Number(pAckDelay.value),
    retryDeadline: Number(pRetryDeadline.value),
  };
}

function applyParams(params) {
  pAckMode.value = params.ackMode;
  pAckDelay.value = String(params.ackDelay);
  pAckDelayVal.textContent = String(params.ackDelay);
  pRetryDeadline.value = String(params.retryDeadline);
  syncAckDelayVisibility();
}

function syncAckDelayVisibility() {
  pgAckDelay.style.opacity = pAckMode.value === 'drop' ? '0.35' : '1';
  pAckDelay.disabled = pAckMode.value === 'drop';
}

pAckMode.addEventListener('change', syncAckDelayVisibility);
pAckDelay.addEventListener('input', () => {
  pAckDelayVal.textContent = pAckDelay.value;
});

// ---------------------------------------------------------------------------
// URL param loading
// ---------------------------------------------------------------------------
function loadFromURL() {
  const { params, warnings } = decodeURL(
    location.search, adapter.axes, adapter.defaults
  );
  applyParams(params);
  if (warnings.length) {
    urlWarning.textContent = 'URL parameters adjusted: ' + warnings.join('; ');
    urlWarning.classList.add('visible');
  }
}

function pushToURL(params) {
  const qs = encodeURL(params);
  history.replaceState(null, '', '?' + qs);
}

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------
function runScan() {
  btnScan.disabled = true;
  btnScan.textContent = 'Scanning…';
  scanSummary.innerHTML = '';
  btnUse.disabled = true;

  // Yield to browser paint before the synchronous scan
  setTimeout(() => {
    const result = scanAll(adapter);
    lastReproducer = result.firstReproducer;

    const { total, brokenFailures, fixedFailures } = result;
    const brokenCls = brokenFailures > 0 ? 'fail' : 'pass';
    const fixedCls  = fixedFailures  > 0 ? 'fail' : 'pass';

    scanSummary.innerHTML =
      `Scanned <strong>${total}</strong> combinations — ` +
      `broken <span class="${brokenCls}">${brokenFailures}</span> failure${brokenFailures !== 1 ? 's' : ''}, ` +
      `fixed <span class="${fixedCls}">${fixedFailures}</span> failure${fixedFailures !== 1 ? 's' : ''}` +
      (lastReproducer ? ` · first: <em>${adapter.label(lastReproducer.params)}</em>` : '');

    btnUse.disabled = !lastReproducer;
    btnScan.disabled = false;
    btnScan.textContent = 'Find a failure';
  }, 0);
}

btnScan.addEventListener('click', runScan);

btnUse.addEventListener('click', () => {
  if (!lastReproducer) return;
  applyParams(lastReproducer.params);
  pushToURL(lastReproducer.params);
  // Reset so the user runs fresh on the new params.
  replayHandle.reset();
  btnBroken.focus();
});

// ---------------------------------------------------------------------------
// Derive display state from trace
// ---------------------------------------------------------------------------
function deriveServerState(entries) {
  const orders = [];
  const idemEntries = [];
  for (const { type, detail } of entries) {
    if (type === 'committed') {
      const m = detail.match(/order-\S+/i);
      if (m) orders.push(m[0]);
    }
    if (type === 'rejected' && detail.includes('key')) {
      const existing = detail.match(/existing (\S+)/)?.[1];
      if (existing) idemEntries.push(`key → ${existing}`);
    }
  }
  return {
    count: orders.length,
    ids: orders.length ? orders.join(', ') : '—',
    idem: idemEntries.length ? idemEntries.join('; ') : 'empty',
  };
}

// ---------------------------------------------------------------------------
// Comparison table
// ---------------------------------------------------------------------------
function updateComparison() {
  if (!lastBrokenResult || !lastFixedResult) {
    compPanel.classList.remove('visible');
    return;
  }
  const bs = deriveServerState(lastBrokenResult.trace.entries);
  const fs = deriveServerState(lastFixedResult.trace.entries);
  const bOk = adapter.invariant(lastBrokenResult.outcome);
  const fOk = adapter.invariant(lastFixedResult.outcome);

  cmpBody.innerHTML = `
    <tr>
      <td class="val">Invariant</td>
      <td class="${bOk ? 'fixed' : 'broken'}">${bOk ? '✓ pass' : '✗ fail'}</td>
      <td class="${fOk ? 'fixed' : 'broken'}">${fOk ? '✓ pass' : '✗ fail'}</td>
    </tr>
    <tr>
      <td class="val">Orders created</td>
      <td class="${bs.count > 1 ? 'broken' : 'fixed'}">${bs.count}</td>
      <td class="${fs.count > 1 ? 'broken' : 'fixed'}">${fs.count}</td>
    </tr>
    <tr>
      <td class="val">Order IDs</td>
      <td class="val">${escHtml(bs.ids)}</td>
      <td class="val">${escHtml(fs.ids)}</td>
    </tr>
    <tr>
      <td class="val">Idempotency store</td>
      <td class="val">${escHtml(bs.idem)}</td>
      <td class="val">${escHtml(fs.idem)}</td>
    </tr>
  `;
  compPanel.classList.add('visible');
}

// ---------------------------------------------------------------------------
// Render callback for wireReplay
// ---------------------------------------------------------------------------
function render(entries, isBroken, finished, result) {
  renderTimeline(timelineEl, entries);

  const cs = deriveClientState(entries);
  csStatus.textContent    = cs.status;
  csKey.textContent       = cs.key;
  csAttempts.textContent  = String(cs.attempts);
  csConfirmed.textContent = cs.confirmed;

  const ss = deriveServerState(entries);
  ssCount.textContent = String(ss.count);
  ssIds.textContent   = ss.ids;
  ssIdem.textContent  = ss.idem;

  ssCount.className = ss.count > 1 ? 'state-value highlight' : 'state-value ok';
  ssIds.className   = ss.count > 1 ? 'state-value highlight' : 'state-value ok';

  if (!finished) return;

  if (isBroken) lastBrokenResult = result;
  else lastFixedResult = result;
  updateComparison();
  btnShare.disabled = false;

  if (!adapter.invariant(result.outcome)) {
    outcomeBadge.className = 'outcome-badge broken';
    outcomeBadge.textContent = `✗ FAIL — ${ss.count} order${ss.count !== 1 ? 's' : ''} created`;
  } else {
    outcomeBadge.className = 'outcome-badge fixed';
    outcomeBadge.textContent = `✓ PASS — ${ss.count} order created`;
  }
}

function resetUI({ preserveComparison = false } = {}) {
  outcomeBadge.className = 'outcome-badge hidden';
  outcomeBadge.textContent = '';
  renderTimeline(timelineEl, []);
  csStatus.textContent    = 'idle';
  csKey.textContent       = '—';
  csAttempts.textContent  = '0';
  csConfirmed.textContent = 'none';
  ssCount.textContent = '0'; ssCount.className = 'state-value';
  ssIds.textContent   = '—'; ssIds.className   = 'state-value';
  ssIdem.textContent  = 'empty';
  if (!preserveComparison) {
    lastBrokenResult = null;
    runParams = null;
  }
  lastFixedResult = null;
  compPanel.classList.remove('visible');
  btnShare.disabled = true;
}

// ---------------------------------------------------------------------------
// Share / Export
// ---------------------------------------------------------------------------
btnShare.addEventListener('click', () => {
  const params = runParams;
  const mode   = lastFixedResult ? 'fixed' : 'broken';
  const src    = lastFixedResult ?? lastBrokenResult;
  if (!src) return;

  const fixture = toFixture('checkout', params, mode, src.outcome, src.trace);
  const json = JSON.stringify(fixture, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `checkout-${mode}-${Date.now()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  // Also update URL for sharing
  pushToURL(params);
});

// ---------------------------------------------------------------------------
// Replay both modes against the parameters captured at the start of the first run.
function simulate(mode) {
  if (mode === 'broken') runParams = readParams();
  pushToURL(runParams);
  return adapter.simulate(runParams, mode);
}

const replayHandle = wireReplay({
  simulate,
  render,
  reset: resetUI,
  brokenButton: btnBroken,
  fixedButton: btnFixed,
  resetButton: btnReset,
});
for (const input of [pAckMode, pAckDelay, pRetryDeadline]) {
  input.addEventListener('input', () => replayHandle.reset());
}

// ---------------------------------------------------------------------------
// Keyboard extras
// ---------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.closest?.('input, select, textarea, [contenteditable]')) return;
  if (e.code === 'KeyF') { e.preventDefault(); runScan(); }
});

// ---------------------------------------------------------------------------
// Init: load URL params, then sync UI
// ---------------------------------------------------------------------------
loadFromURL();
syncAckDelayVisibility();
