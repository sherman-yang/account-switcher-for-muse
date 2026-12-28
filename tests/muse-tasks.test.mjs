// How a running task of Muse is noticed. Run: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUnfinishedTask, museIsWorking } from '../extension/muse-tasks.js';

const MARK = '\u2060\uFE09\uFE0D\uFE00\uFE0A'; // what Muse adds for its ID, which starts with “jnak”

test('knows the states of a task that a switch would stop', () => {
  for (const sign of ['⏳', '▶️', '⏸️']) assert.equal(isUnfinishedTask(`${sign} Muse${MARK}`), true, sign);
  assert.equal(isUnfinishedTask(`▶️ Muse · 3${MARK}`), true);
  assert.equal(isUnfinishedTask(`▶️ A very long name that Muse has shorte…${MARK}`), true);
  for (const sign of ['✅', '❌', '⏹️']) assert.equal(isUnfinishedTask(`${sign} Muse${MARK}`), false, sign);
});

test('ignores the tab groups of the user', () => {
  for (const title of ['▶️ Videos', '⏳ Later', '⏸️', 'Muse', '', undefined]) assert.equal(isUnfinishedTask(title), false, title);
});

test('looks at all tab groups, and does not hide a failure', async () => {
  const api = (query) => ({ tabGroups: { query } });
  assert.equal(await museIsWorking(api(async () => [{ title: 'Work' }, { title: `▶️ Muse${MARK}` }])), true);
  assert.equal(await museIsWorking(api(async () => [{ title: `✅ Muse${MARK}` }, {}])), false);
  assert.equal(await museIsWorking(api(async () => [])), false);
  await assert.rejects(museIsWorking(api(async () => { throw new Error('no'); })));
  await assert.rejects(museIsWorking({}));
});
