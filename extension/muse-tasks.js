// Tells whether the Muse extension is working in this Chrome.
//
// Muse keeps the tabs that it works in together in a tab group. The title of the group
// starts with a sign for the state of the task and ends with an invisible mark. A task
// that isn't finished has priority there over the finished ones.

export const TAB_GROUPS = { permissions: ['tabGroups'] };

const MUSE_MARK = /\u2060[\uFE00-\uFE0F]{4}$/u;
// Starting, working, and waiting or paused. The others are done, failed and stopped.
const UNFINISHED = /^(?:\u23F3|\u25B6|\u23F8)/u;

export const isUnfinishedTask = (title) => MUSE_MARK.test(title ?? '') && UNFINISHED.test(title);

// Needs the optional permission TAB_GROUPS.
export async function museIsWorking(api) {
  const groups = await api.tabGroups.query({});
  return groups.some(({ title }) => isUnfinishedTask(title));
}
