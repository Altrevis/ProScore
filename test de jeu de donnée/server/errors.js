/**
 * L'API-Football renvoie toujours HTTP 200 avec un champ `errors` qui vaut
 * [] quand tout va bien, ou un objet { clé: message } (parfois un tableau d'objets).
 * On normalise en liste de paires [clé, message].
 */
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

/** Erreurs qu'il ne faut PAS mettre en cache : clé invalide, quota/minute dépassé, compte suspendu… */
export function isTransientError(errors) {
  return errors.some(
    ([k, v]) =>
      /token|access|key|requests|ratelimit|subscription|suspend/i.test(k) ||
      /rate ?limit|request limit|too many|application key|not subscribed|suspended|missing/i.test(v),
  );
}
