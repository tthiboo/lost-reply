import { findBoundary } from './explorer.js';
import { encodeURL } from './fixture.js';

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function eventSummary(event) {
  return event ? `t=${event.tick} · ${event.detail}` : 'No further event';
}

export function mountBoundary(adapter, { axisNames, outcome, rule }) {
  const section = document.getElementById('boundary');
  const button = document.getElementById('btn-boundary');
  const result = document.getElementById('boundary-result');
  button.addEventListener('click', () => {
    const pair = findBoundary(adapter);
    if (!pair) {
      result.textContent = 'No adjacent passing and failing cases were found in this range.';
      return;
    }
    const { axis, passing, failing, firstDifference } = pair;
    const message = element('p', `One change · ${axisNames[axis] ?? axis}: ${passing.params[axis]} → ${failing.params[axis]}`, 'boundary-lead');
    const cards = element('div', '', 'boundary-cards');
    [passing, failing].forEach((side, i) => {
      const card = element('article', '', i ? 'boundary-case boundary-fail' : 'boundary-case');
      const link = element('a', 'Load this case');
      link.href = `?${encodeURL(side.params)}#run`;
      card.append(
        element('h3', i ? 'Fails before the fix' : 'Passes before the fix'),
        element('strong', outcome(side.run.outcome), 'boundary-outcome'),
        element('p', side.label),
        element('p', eventSummary(firstDifference[i]), 'boundary-event'),
        element('p', `After fix: ${outcome(side.fixed.outcome)} · ${side.fixedPasses ? 'passes' : 'fails'}`),
        link,
      );
      cards.append(card);
    });
    result.replaceChildren(message, element('p', rule, 'boundary-rule'), cards);
    section.classList.add('has-result');
  });
}
