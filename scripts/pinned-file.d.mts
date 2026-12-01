// Types for scripts/pinned-file.mjs, for the tests.
export interface PinnedEntry { name: string; url: string; sha256?: string; to: string }
export interface PinnedResult { name: string; url: string; sha256: string; path: string }
export function fetchPinned(entry: PinnedEntry, vendorDir: string, fetchFn?: (url: string, init?: RequestInit) => Promise<Response>): Promise<PinnedResult>;
