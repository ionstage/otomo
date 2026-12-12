// Wording that depends on the kind of part, "scale", "chords" or "drums".
// Each variant carries data-for with its kind, and only the chosen kind's
// is shown.
export function showPartText(root, kind) {
  for (const element of root.querySelectorAll('[data-for]')) {
    element.hidden = element.dataset.for !== kind;
  }
}

// The line saying what a part is, which also names the melody: each
// variant carries data-kind with "melody", "scale", "chords" or "drums", and
// only `kind`'s is shown, or none for null.
export function showPartKind(root, kind) {
  for (const element of root.querySelectorAll('[data-kind]')) {
    element.hidden = element.dataset.kind !== kind;
  }
}
