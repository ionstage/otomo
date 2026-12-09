// Wording that depends on the kind of part, "scale", "chords" or "drums".
// Each variant carries data-for with its kind, and only the chosen kind's
// is shown.
export function showPartText(root, kind) {
  for (const element of root.querySelectorAll('[data-for]')) {
    element.hidden = element.dataset.for !== kind;
  }
}
