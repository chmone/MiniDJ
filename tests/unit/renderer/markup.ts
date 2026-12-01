// Test support: renders a component to markup with React's own server renderer, and reads elements out
// of it by their test id. Every helper matches the id literally: ids such as `cap-+`, `capline-9-*` and
// `app-Spotify.exe` hold characters that mean something in a regular expression.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** The component's markup. The static renderer puts nothing (no `<!-- -->`) between adjacent pieces of text. */
export function markup<P extends object>(c: (p: P) => ReactNode, props: P): string {
  return renderToStaticMarkup(createElement(c, props));
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the renderer escapes in text and attributes, back to the characters. `&amp;` goes last, so `&amp;lt;` reads `&lt;`. */
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');

const stripTags = (s: string) => s.replace(/<[^>]*>/g, '');

/** The start tag of the element with this test id and where it begins; null when there is none. */
function find(html: string, testId: string): { start: string; at: number } | null {
  // The renderer escapes `>` inside attribute values, so a start tag never holds one.
  const m = new RegExp(`<[a-zA-Z][^>]*\\sdata-testid="${escapeRegExp(testId)}"[^>]*>`).exec(html);
  return m ? { start: m[0], at: m.index } : null;
}

/** What lies between the element's start tag and the first end tag of its name; '' for a void element; null when there is no such element. */
function inner(html: string, testId: string): string | null {
  const found = find(html, testId);
  if (!found) return null;
  if (found.start.endsWith('/>')) return '';
  const name = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(found.start)![1]!;
  const from = found.at + found.start.length;
  const end = html.indexOf(`</${name}>`, from);
  return end < 0 ? null : html.slice(from, end);
}

/** The element's start tag, or '' when there is none. */
export function tag(html: string, testId: string): string {
  return find(html, testId)?.start ?? '';
}

/** The element's text, its tags removed and its entities decoded; null when there is none. For elements with no nested element of the same name. */
export function text(html: string, testId: string): string | null {
  const content = inner(html, testId);
  return content === null ? null : decode(stripTags(content));
}

const valueOf = (attributes: string, label: string): string => {
  const m = /\svalue="([^"]*)"/.exec(attributes);
  return m ? decode(m[1]!) : label;
};

/** The select's options as `[value, label]` pairs, in order; none when there is no such select. */
export function options(html: string, testId: string): [string, string][] {
  const content = inner(html, testId) ?? '';
  return [...content.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].map((m) => {
    const label = decode(stripTags(m[2]!));
    return [valueOf(m[1]!, label), label];
  });
}

/** The value of the select's option marked `selected=""`, or null. */
export function selected(html: string, testId: string): string | null {
  const content = inner(html, testId) ?? '';
  for (const m of content.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)) {
    if (/\sselected=""/.test(m[1]!)) return valueOf(m[1]!, decode(stripTags(m[2]!)));
  }
  return null;
}
