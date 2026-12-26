import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PUBLIC = path.join(REPO, 'apps/web/public');

/** Reads a colour from tokens.css, so assets and UI cannot drift apart. */
function token(name: string): string {
  const css = readFileSync(path.join(REPO, 'apps/web/src/styles/tokens.css'), 'utf8');
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`token --${name} not found`);
  return m[1]!.toLowerCase();
}

export const COLORS = {
  bg: token('bg'),
  accent: token('accent'),
  accentInk: token('accent-ink'),
  accentSoft: token('accent-soft'),
  onAccent: token('on-accent'),
  text: token('text'),
  muted: token('text-muted'),
};

/**
 * The mark (DESIGN.md, Shapes): a lime bookmark with a face, the friend who remembers how you work.
 * Flat fills on a 24px grid, no gradients or filters. Logo.tsx, index.html and install.html draw the same
 * paths inline; apps/web/test/design.test.ts checks that they match.
 */
export const MARK = {
  body: 'M7 2h10a3 3 0 0 1 3 3v15.6c0 1.1-1.2 1.7-2.1 1.1L12 17.6l-5.9 4.1C5.2 22.3 4 21.7 4 20.6V5a3 3 0 0 1 3-3z',
  eyes: 'M7.6 8.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM13.6 8.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0z',
  smile: 'M8.348 12.246A4.764 4.764 0 0 0 15.652 12.246A.85.85 0 0 0 14.349 11.154A3.064 3.064 0 0 1 9.651 11.154A.85.85 0 0 0 8.348 12.246z',
};

export const markPaths = (): string =>
  `<path fill="${COLORS.accent}" d="${MARK.body}"/><path fill="${COLORS.text}" d="${MARK.eyes}${MARK.smile}"/>`;

export const logoSvg = (): string => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${markPaths()}</svg>\n`;

/** The mark on an ink tile. */
export const tileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${COLORS.text}"/><g transform="translate(4 4)">${markPaths()}</g></svg>\n`;

/** The same tile redrawn on the 16px grid: whole pixels, and eyes only, because a smile blurs at this size. */
export const smallTileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" rx="3.5" fill="${COLORS.text}"/><path fill="${COLORS.accent}" d="M4 2h8a1 1 0 0 1 1 1v11h-1l-4-3-4 3H3V3a1 1 0 0 1 1-1z"/><path fill="${COLORS.text}" d="M5 5h2v2H5zM9 5h2v2H9z"/></svg>\n`;
