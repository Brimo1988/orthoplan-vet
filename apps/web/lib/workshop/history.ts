/**
 * Pile d'annulation illimitée, par instantanés immuables du plan.
 *
 * Un plan est un petit objet JSON ; les modifications recopient seulement les branches touchées
 * (partage structurel), si bien que conserver chaque état coûte peu. C'est plus simple et plus sûr
 * qu'une pile de commandes inverses : aucune commande ne peut « oublier » une partie de l'état.
 */
export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** Nouvel état, annulable. Sans effet si l'état est identique (même référence). */
export function push<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present], present: next, future: [] };
}

/**
 * Remplace l'état courant SANS créer d'entrée (aperçu pendant un glisser).
 * À conclure par `commitFrom(base)` pour qu'un seul « annuler » ramène à l'état d'avant le geste.
 */
export function replace<T>(h: History<T>, next: T): History<T> {
  return next === h.present ? h : { ...h, present: next };
}

/** Conclut un geste commencé à `base` : une seule entrée d'annulation pour tout le geste. */
export function commitFrom<T>(h: History<T>, base: T): History<T> {
  if (base === h.present) return h;
  return { past: [...h.past, base], present: h.present, future: [] };
}

export function canUndo<T>(h: History<T>): boolean {
  return h.past.length > 0;
}

export function canRedo<T>(h: History<T>): boolean {
  return h.future.length > 0;
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}
