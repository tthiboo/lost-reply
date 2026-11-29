import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { adapter as checkout } from '../apps/checkout/adapter.js';
import { adapter as autosave } from '../apps/autosave/adapter.js';
import { fromFixture } from '../core/fixture.js';

const adapters = new Map([['checkout', checkout], ['autosave', autosave]]);

try {
  const [, , path] = process.argv;
  if (!path) throw new Error('Usage: node tools/replay-fixture.js path/to/fixture.json');
  const fixture = fromFixture(JSON.parse(await readFile(path, 'utf8')));
  const adapter = adapters.get(fixture.app);
  if (!adapter) throw new Error('Unknown fixture app');
  if (fixture.mode !== 'broken' && fixture.mode !== 'fixed') {
    throw new Error('Unknown fixture mode');
  }
  const params = Object.fromEntries(Object.entries(adapter.axes).map(([name, values]) => {
    const value = fixture.params[name];
    if (!values.includes(value)) throw new Error(`Invalid fixture parameter ${name}`);
    return [name, value];
  }));
  const outcomes = Object.fromEntries(['broken', 'fixed'].map(mode => {
    const result = adapter.simulate(params, mode);
    return [mode, {
      ...result,
      passesInvariant: adapter.invariant(result.outcome),
    }];
  }));
  const original = outcomes[fixture.mode];
  const traceMatches = isDeepStrictEqual(original.trace.entries, fixture.trace)
    && isDeepStrictEqual(original.outcome, fixture.outcome);
  console.log(JSON.stringify({
    app: fixture.app,
    params,
    traceMatches,
    broken: { outcome: outcomes.broken.outcome, passes: outcomes.broken.passesInvariant },
    fixed: { outcome: outcomes.fixed.outcome, passes: outcomes.fixed.passesInvariant },
  }, null, 2));
  if (!traceMatches || !outcomes.fixed.passesInvariant) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
