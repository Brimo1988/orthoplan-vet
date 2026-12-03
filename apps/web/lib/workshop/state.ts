/**
 * État d'édition de l'atelier : historique du plan + geste en cours (glisser une poignée,
 * déplacer un objet). Un geste prévisualise sans créer d'entrée, puis se valide en une seule.
 */
import type { Plan } from "@orthoplan/plan-schema";
import { commitFrom, createHistory, push, redo, replace, undo, type History } from "./history";

export interface EditorState {
  history: History<Plan>;
  /** Plan au début du geste en cours, ou null s'il n'y a pas de geste. */
  gestureBase: Plan | null;
}

export type EditorAction =
  | { type: "apply"; fn: (p: Plan) => Plan }
  | { type: "preview"; fn: (base: Plan) => Plan }
  | { type: "commit" }
  | { type: "cancelGesture" }
  | { type: "undo" }
  | { type: "redo" };

export function initEditor(plan: Plan): EditorState {
  return { history: createHistory(plan), gestureBase: null };
}

export function editorReducer(s: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case "apply": {
      // Une action ponctuelle pendant un geste conclut d'abord le geste.
      const h = s.gestureBase ? commitFrom(s.history, s.gestureBase) : s.history;
      const next = a.fn(h.present);
      return { history: push(h, next), gestureBase: null };
    }
    case "preview": {
      const base = s.gestureBase ?? s.history.present;
      return { history: replace(s.history, a.fn(base)), gestureBase: base };
    }
    case "commit":
      return s.gestureBase
        ? { history: commitFrom(s.history, s.gestureBase), gestureBase: null }
        : s;
    case "cancelGesture":
      return s.gestureBase ? { history: replace(s.history, s.gestureBase), gestureBase: null } : s;
    case "undo":
    case "redo": {
      const h = s.gestureBase ? replace(s.history, s.gestureBase) : s.history;
      return { history: a.type === "undo" ? undo(h) : redo(h), gestureBase: null };
    }
  }
}
