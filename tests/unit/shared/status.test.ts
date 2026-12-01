import { expect, test } from 'vitest';
import { recordTime } from '../../../src/shared/status';
test("a recording's time: m:ss under an hour, h:mm:ss from an hour", () => {
  expect([0, 9, 75, 3599, 3600, 3725, 36000].map(recordTime)).toEqual(['0:00', '0:09', '1:15', '59:59', '1:00:00', '1:02:05', '10:00:00']);
});
