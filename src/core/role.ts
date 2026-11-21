/** File roles: tests and side directories are demoted in ranking unless the query asks for them. */

import { wordsOf } from "./query.ts";

const TEST_RX = /(^|\/)(tests?|__tests__|spec|specs|e2e)(\/|$)|(^|\/)(test_[^/]*|[^/]*_test\.\w+|[^/]*\.(test|spec)\.\w+|[^/]*tests?\.(java|kt|cs|swift|php|rb)|conftest\.py)$/i;
const AUX_RX = /(^|\/)(experiments?|bench(marks?)?|examples?|samples?|demos?|fixtures?|scripts?|docs?|vendor|third_party|contrib)(\/|$)/i;

/**
 * How much a file's score is scaled by its role. Tests and side directories repeat the names of the code they
 * exercise (and are big), so they outrank the code that answers "where is X" unless the query asks for them:
 * a query word that names the role (test, bench, example...) or a directory on the path switches the demotion off.
 */
export function roleFactor(path: string, tokens: string[]): number {
  const lower = path.toLowerCase();
  if (TEST_RX.test(lower)) return tokens.some((t) => /^(tests?|spec|specs|e2e|fixtures?|mock|coverage)$/.test(t)) ? 1 : 0.45;
  if (AUX_RX.test(lower)) {
    const segs = lower.split("/").slice(0, -1).flatMap(wordsOf);
    return tokens.some((t) => segs.includes(t) || /^(bench|benchmark|example|demo|script|doc|experiment)s?$/.test(t)) ? 1 : 0.6;
  }
  return 1;
}
