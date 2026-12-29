import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { files, stamped } from '../bin/stamp.js';

test('script versions are up to date (npm run stamp)', () => {
  files.forEach((f, i) => assert.equal(readFileSync(f, 'utf8'), stamped[i], f.pathname));
});
