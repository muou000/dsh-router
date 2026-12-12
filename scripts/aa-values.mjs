export function micros(usd) {
  if (!Number.isFinite(usd) || usd < 0) return undefined;
  const result = Math.round(usd * 1_000_000);
  // Zero means confirmed free, never a rounded-down positive price.
  return Number.isSafeInteger(result) && (usd === 0 || result > 0) ? result : undefined;
}

const labels = new Map([
  ['none', 'none'], ['non-reasoning', 'none'], ['non-thinking', 'none'], ['no-thinking', 'none'], ['off', 'none'],
  ['minimal', 'minimal'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'],
  ['xhigh', 'xhigh'], ['x-high', 'xhigh'], ['extra-high', 'xhigh'], ['max', 'max'],
  ['thinking', 'thinking'], ['reasoning', 'reasoning'],
]);

export function effortKey(value) {
  return typeof value === 'string' ? labels.get(value.toLowerCase().replaceAll(' ', '-')) : undefined;
}

// Only a standalone known effort suffix permits an inferred release alias.
export function effortSuffix(name) {
  const match = /\(([^()]*)\)$/u.exec(name);
  if (!match) return { qualified: false };
  const [label, ...extra] = match[1].split(',');
  const slug = label.trim().toLowerCase().replaceAll(' ', '-');
  const effort = effortKey(slug);
  const qualified = !effort || extra.length > 0 || /\([^()]*\)\s*$/u.test(name.slice(0, match.index));
  return { slug, effort, qualified };
}
