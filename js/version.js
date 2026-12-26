// The game's version, the only place it is written in the code. It is
// changed by hand on the branch that prepares a release, before the tag.
// See "The version in the game" in section 9 of docs/design.md.

export const VERSION = '1.0.0';

// The GitHub Release for this version.
export const RELEASE_URL = `https://github.com/ionstage/otomo/releases/tag/v${VERSION}`;

// Fills in and shows the version in each footer under `root`, such as the
// page's document.
export function showVersion(root) {
  for (const place of root.querySelectorAll('.site-version')) {
    const link = place.querySelector('a');
    link.textContent = `v${VERSION}`;
    link.href = RELEASE_URL;
    place.hidden = false;
  }
}
