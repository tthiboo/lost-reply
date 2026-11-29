/**
 * apps/autosave/app.js
 * Autosave explorer UI.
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
const arrivalPreview = document.getElementById('arrival-preview');

const pOlderDelay    = document.getElementById('p-olderDelay');
const pOlderDelayVal = document.getElementById('p-olderDelay-val');
const pNewerDelay    = document.getElementById('p-newerDelay');
const pNewerDelayVal = document.getElementById('p-newerDelay-val');

const csRev        = document.getElementById('cs-rev');
const csContent    = document.getElementById('cs-content');
const csRev1       = document.getElementById('cs-rev1-arrival');
const csRev2       = document.getElementById('cs-rev2-arrival');
const draftDisplay = document.getElementById('draft-display');
const draftRevLabel = document.getElementById('draft-rev-label');
const draftContent = document.getElementById('draft-content');
const ssRev        = document.getElementById('ss-rev');
const ssApplied    = document.getElementById('ss-applied');
const ssRejected   = document.getElementById('ss-rejected');
const timelineEl   = document.getElementById('timeline');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let lastReproducer  = null;
let lastBrokenResult = null;
let runParams = null;
let lastFixedResult  = null;

// ---------------------------------------------------------------------------
// Parameter helpers
// ---------------------------------------------------------------------------
function readParams() {
  return {
    olderDelay: Number(pOlderDelay.value),
    newerDelay: Number(pNewerDelay.value),
  };
}

function applyParams(params) {
  pOlderDelay.value = String(params.olderDelay);
  pOlderDelayVal.textContent = String(params.olderDelay);
  pNewerDelay.value = String(params.newerDelay);
  pNewerDelayVal.textContent = String(params.newerDelay);
  updateArrivalPreview();
}

function updateArrivalPreview() {
  const older = Number(pOlderDelay.value);
  const newer = Number(pNewerDelay.value);
  const rev1Tick = older;          // sent at t=0
  const rev2Tick = 5 + newer;      // sent at t=5
  let note = `rev-1 arrives t=${rev1Tick}, rev-2 arrives t=${rev2Tick}`;
  if (rev1Tick > rev2Tick) {
    note += ' — rev-1 is <strong style="color:var(--c-broken)">late</strong>';
  } else if (rev1Tick === rev2Tick) {
    note += ' — tie (rev-2 wins)';
  } else {
    note += ' — in order';
  }
  arrivalPreview.innerHTML = note;
  csRev1.textContent = `t=${rev1Tick}`;
  csRev2.textContent = `t=${rev2Tick}`;
}

pOlderDelay.addEventListener('input', () => {
  pOlderDelayVal.textContent = pOlderDelay.value;
  updateArrivalPreview();
});
pNewerDelay.addEventListener('input', () => {
  pNewerDelayVal.textContent = pNewerDelay.value;
  updateArrivalPreview();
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

  setTimeout(() => {
    const result = scanAll(adapter);
    lastReproducer = result.firstReproducer;

    const { total, brokenFailures, fixedFailures } = result;
    const bc = brokenFailures > 0 ? 'fail' : 'pass';
    const fc = fixedFailures  > 0 ? 'fail' : 'pass';

    scanSummary.innerHTML =
      `Scanned <strong>${total}</strong> combinations — ` +
      `broken <span class="${bc}">${brokenFailures}</span> failure${brokenFailures !== 1 ? 's' : ''}, ` +
      `fixed <span class="${fc}">${fixedFailures}</span> failure${fixedFailures !== 1 ? 's' : ''}` +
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
  replayHandle.reset();
  btnBroken.focus();
});

// ---------------------------------------------------------------------------
// Derive display state from trace
// ---------------------------------------------------------------------------
function deriveClientState(entries) {
  let rev = '—', content = '—';
  for (const { type, detail } of entries) {
    if (type === 'sent') {
      const revM = detail.match(/rev-(\d+)/);
      if (revM) rev = revM[1];
      const cm = detail.match(/"([^"]+)"/);
      if (cm) content = cm[1];
    }
  }
  return { rev, content };
}

function deriveServerState(entries) {
  let currentRev = 0, currentContent = 'waiting…', applied = 0, rejected = 0;
  for (const { type, detail } of entries) {
    if (type === 'committed') {
      applied++;
      const rm = detail.match(/rev-(\d+)/);
      if (rm) currentRev = Number(rm[1]);
      const cm = detail.match(/"([^"]+)"/);
      if (cm) currentContent = cm[1];
    }
    if (type === 'rejected') rejected++;
  }
  return { currentRev, currentContent, applied, rejected };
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
      <td class="val">Invariant (rev=2)</td>
      <td class="${bOk ? 'fixed' : 'broken'}">${bOk ? '✓ pass' : '✗ fail'}</td>
      <td class="${fOk ? 'fixed' : 'broken'}">${fOk ? '✓ pass' : '✗ fail'}</td>
    </tr>
    <tr>
      <td class="val">Final revision</td>
      <td class="${bs.currentRev < 2 ? 'broken' : 'fixed'}">${bs.currentRev}</td>
      <td class="${fs.currentRev < 2 ? 'broken' : 'fixed'}">${fs.currentRev}</td>
    </tr>
    <tr>
      <td class="val">Stored content</td>
      <td class="val">${escHtml(bs.currentContent)}</td>
      <td class="val">${escHtml(fs.currentContent)}</td>
    </tr>
    <tr>
      <td class="val">Writes applied</td>
      <td class="val">${bs.applied}</td>
      <td class="val">${fs.applied}</td>
    </tr>
    <tr>
      <td class="val">Writes rejected</td>
      <td class="val">${bs.rejected}</td>
      <td class="val">${fs.rejected}</td>
    </tr>
  `;
  compPanel.classList.add('visible');
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------------------
// Render callback
// ---------------------------------------------------------------------------
function render(entries, isBroken, finished, result) {
  renderTimeline(timelineEl, entries);

  const cs = deriveClientState(entries);
  csRev.textContent     = cs.rev;
  csContent.textContent = cs.content;

  const ss = deriveServerState(entries);
  ssRev.textContent      = String(ss.currentRev);
  ssApplied.textContent  = String(ss.applied);
  ssRejected.textContent = String(ss.rejected);

  draftRevLabel.textContent = `revision ${ss.currentRev}`;
  draftContent.textContent  = ss.currentContent;
  draftDisplay.className    = ss.currentRev > 0 ? 'draft-box fresh' : 'draft-box';

  if (!finished) return;

  if (isBroken) lastBrokenResult = result;
  else lastFixedResult = result;
  updateComparison();
  btnShare.disabled = false;

  if (isBroken) {
    const isStale = ss.currentContent !== 'Hello World';
    draftDisplay.className = `draft-box ${isStale ? 'stale' : 'fresh'}`;
    outcomeBadge.className = 'outcome-badge broken';
    outcomeBadge.textContent = `✗ FAIL — stored: "${ss.currentContent}" (rev ${ss.currentRev})`;
  } else {
    draftDisplay.className = 'draft-box fresh';
    outcomeBadge.className = 'outcome-badge fixed';
    outcomeBadge.textContent = `✓ PASS — stored: "${ss.currentContent}" (rev ${ss.currentRev})`;
  }
}

function resetUI({ preserveComparison = false } = {}) {
  outcomeBadge.className = 'outcome-badge hidden';
  outcomeBadge.textContent = '';
  renderTimeline(timelineEl, []);
  csRev.textContent     = '—';
  csContent.textContent = '—';
  draftRevLabel.textContent = 'revision —';
  draftContent.textContent  = 'waiting…';
  draftDisplay.className    = 'draft-box';
  ssRev.textContent      = '0';
  ssApplied.textContent  = '0';
  ssRejected.textContent = '0';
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
  const fixture = toFixture('autosave', params, mode, src.outcome, src.trace);
  const json = JSON.stringify(fixture, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `autosave-${mode}-${Date.now()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
for (const input of [pOlderDelay, pNewerDelay]) {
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
// Init
// ---------------------------------------------------------------------------
loadFromURL();
updateArrivalPreview();
