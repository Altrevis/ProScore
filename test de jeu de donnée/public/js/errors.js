/** Même logique que server/errors.js : `errors` vaut [] ou { clé: message } (parfois un tableau d'objets). */
export function normalizeErrors(errors) {
  if (!errors) return [];
  const str = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  if (Array.isArray(errors)) {
    return errors.flatMap((e, i) =>
      e && typeof e === 'object' ? Object.entries(e).map(([k, v]) => [k, str(v)]) : [[String(i), str(e)]],
    );
  }
  if (typeof errors === 'object') return Object.entries(errors).map(([k, v]) => [k, str(v)]);
  return [['error', String(errors)]];
}
