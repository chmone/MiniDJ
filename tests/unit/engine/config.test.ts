import { expect, test } from 'vitest';
import { parseEngineConfig } from '../../../src/engine/protocol';
import { DEFAULT_FEEL } from '../../../src/shared/actions';

const defaults = { inputMatch: '', feel: DEFAULT_FEEL, testMode: false };

test('a well-formed configuration is kept', () => {
  const c = { inputMatch: 'Fake', feel: { tapSeconds: 0.1, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 8 }, testMode: true };
  expect(parseEngineConfig(JSON.stringify(c))).toEqual(c);
});

test('missing or unreadable configuration gives the defaults', () => {
  expect(parseEngineConfig(undefined)).toEqual(defaults);
  expect(parseEngineConfig('{nope')).toEqual(defaults);
  expect(parseEngineConfig('null')).toEqual(defaults);
  expect(parseEngineConfig('[1]')).toEqual(defaults);
});

test('each wrong field falls back on its own', () => {
  expect(parseEngineConfig(JSON.stringify({ inputMatch: 7, feel: { tapSeconds: 0.2, holdDelaySeconds: 'x' }, testMode: 'yes' }))).toEqual({
    inputMatch: '',
    feel: { ...DEFAULT_FEEL, tapSeconds: 0.2 },
    testMode: false,
  });
  expect(parseEngineConfig(JSON.stringify({ inputMatch: 'Cable', feel: 3 }))).toEqual({ ...defaults, inputMatch: 'Cable' });
  expect(parseEngineConfig(JSON.stringify({ feel: { tapSeconds: -1, holdDelaySeconds: null, holdSecondsCentreToEnd: 1e400 } })).feel).toEqual(DEFAULT_FEEL);
});
