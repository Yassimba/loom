import assert from 'node:assert/strict';
import test from 'node:test';
import { failure } from '../src/roam/failure.ts';
import { fullPath } from '../src/roam/files.ts';
import { runsAt } from '../src/roam/models.ts';

test('a failed run is told in words, never as Roam’s code', () => {
  assert.equal(failure({ reason: 'model_error', detail: 'Rate limited' }), 'Rate limited');
  assert.equal(failure({ reason: 'model_error' }), "The model's answer failed");
  assert.equal(failure({ reason: 'turn_limit', detail: '3 turns' }), 'Reached its turn limit');
  assert.equal(failure({ reason: 'aborted' }), undefined, 'a stop is no failure');
  assert.equal(failure({ reason: 'from_a_later_roam' }), 'from_a_later_roam');
});

test('a typed path is read from the home or the working folder of its machine', () => {
  const at = (input: string) => fullPath(input, '/work/app', '/home/me');
  assert.deepEqual(['~', '~/a/', '../lib', 'src/./b', '/etc', '~x'].map(at), [
    '/home/me',
    '/home/me/a',
    '/work/lib',
    '/work/app/src/b',
    '/etc',
    '/work/app/~x',
  ]);
  assert.equal(fullPath('sub', 'C:\\work', undefined), 'C:\\work\\sub');
});

test('a level the model lacks runs at the next higher one, else its highest', () => {
  assert.equal(runsAt('minimal', ['off', 'low', 'high']), 'low');
  assert.equal(runsAt('max', ['off', 'low', 'high']), 'high');
  assert.equal(runsAt('high', ['off']), 'off');
});
