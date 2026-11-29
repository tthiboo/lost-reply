const MILLISECONDS_PER_TICK = 105;

export function renderTimeline(element, entries) {
  if (!entries.length) {
    element.innerHTML = '<li class="empty-state">Press <strong>Run broken</strong> to start the simulation.</li>';
    return;
  }
  const rows = entries.map(({ tick, type, detail }) => {
    const row = document.createElement('li');
    row.className = `tl-entry ${type}`;
    for (const [className, value] of [
      ['tl-tick', `t=${tick}`], ['tl-type', type], ['tl-detail', detail],
    ]) {
      const label = document.createElement('span');
      label.className = className;
      label.textContent = value;
      row.append(label);
    }
    return row;
  });
  element.replaceChildren(...rows);
  element.scrollTop = element.scrollHeight;
}

export function wireReplay({ simulate, render, reset, brokenButton, fixedButton, resetButton }) {
  let phase = 'idle';
  let timer;

  function syncControls() {
    brokenButton.disabled = phase !== 'idle';
    fixedButton.disabled = phase !== 'broken-done';
    resetButton.disabled = phase === 'idle';
  }

  function clear() {
    clearTimeout(timer);
    phase = 'idle';
    reset();
    syncControls();
  }

  function run(mode) {
    if (phase !== (mode === 'broken' ? 'idle' : 'broken-done')) return;
    phase = 'playing';
    reset({ preserveComparison: mode === 'fixed' });
    syncControls();

    const result = simulate(mode);
    const { entries } = result.trace;
    const ticks = [...new Set(entries.map(({ tick }) => tick))];
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    function frame(index) {
      const tick = ticks[index];
      const finished = index === ticks.length - 1;
      render(entries.filter(entry => entry.tick <= tick), mode === 'broken', finished, result);

      if (!finished) {
        timer = setTimeout(() => frame(index + 1), (ticks[index + 1] - tick) * MILLISECONDS_PER_TICK);
        return;
      }
      phase = mode === 'broken' ? 'broken-done' : 'fixed-done';
      syncControls();
      if ([document.body, brokenButton, fixedButton].includes(document.activeElement)) {
        (mode === 'broken' ? fixedButton : resetButton).focus();
      }
    }
    frame(reducedMotion ? ticks.length - 1 : 0);
  }

  brokenButton.addEventListener('click', () => run('broken'));
  fixedButton.addEventListener('click', () => run('fixed'));
  resetButton.addEventListener('click', () => {
    clear();
    brokenButton.focus();
  });
  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (event.code === 'KeyR' || (event.code === 'Escape' && phase === 'playing')) {
      event.preventDefault();
      clear();
      brokenButton.focus();
    }
    if (event.code === 'Space' && !event.target.closest?.('button, a')) {
      event.preventDefault();
      run(phase === 'idle' ? 'broken' : 'fixed');
    }
  });
  clear();

  return { reset: clear };
}
