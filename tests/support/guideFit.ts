import type { Page } from '@playwright/test';

/** The guide's cells and everything in them that overflow their own box (cut off), named by test id or class; empty when it all shows whole. */
export function guideCutOff(guide: Page): Promise<string[]> {
  return guide.evaluate(() => [...document.querySelectorAll('.guide-head, .key, .key *')]
    .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
    .map((el) => el.getAttribute('data-testid') ?? el.className));
}
