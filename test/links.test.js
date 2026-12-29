import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// Some hosts, such as itch.io, do not open a folder's index.html for a link
// to the folder, so the pages' links to each other name the file.
for (const page of ['index.html', 'compose/index.html']) {
  test(`the links in ${page} name files that exist`, () => {
    const url = new URL(`../${page}`, import.meta.url);
    const links = [...readFileSync(url, 'utf8').matchAll(/\s(?:href|src)="([^"#][^"]*)"/g)]
      .map((match) => match[1])
      .filter((link) => !/^[a-z]+:/i.test(link));
    assert.ok(links.length > 0);
    for (const link of links) {
      const target = new URL(link, url);
      target.search = '';
      target.hash = '';
      assert.ok(existsSync(target) && statSync(target).isFile(), link);
    }
  });
}
