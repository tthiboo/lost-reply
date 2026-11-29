import { Scheduler } from './scheduler.js';
import { Trace } from './trace.js';

export function runScenario(configure) {
  const scheduler = new Scheduler();
  const trace = new Trace();
  const readOutcome = configure(scheduler, trace);
  scheduler.run();
  return { trace, outcome: readOutcome() };
}
