import { AGENT_SKILL_PREFIX, AGENT_SKILL_ROOTS, DIR, FILE, LEGACY } from './constants';
import { agentSkillFile } from './paths';
import { applyPlan, newPlan, readOrNull, stage } from './plan';
import { agentSkillDirs, loadSkills } from './skills';
import { planSyncAgentSkills } from './ops-skills';
import { LoamError, type KbStore } from './types';
import { walk } from './walk';

/** A base made by an older version: it has the old service folder and not (yet, or not completely) the new one. */
export const needsMigration = async (store: KbStore): Promise<boolean> =>
  !(await store.exists(FILE.state)) && (await store.exists(LEGACY.state));

const OLD_IN_HISTORY = encodeURIComponent(`${LEGACY.dir}/`);
const NEW_IN_HISTORY = encodeURIComponent(`${DIR.service}/`);

/** Where a file of the old service folder goes. A history copy also names the file it was taken from, so that part follows. */
function newPath(old: string): string {
  const path = `${DIR.service}${old.slice(LEGACY.dir.length)}`;
  return path.startsWith(`${DIR.history}/`) ? path.replace(`Z-${OLD_IN_HISTORY}`, `Z-${NEW_IN_HISTORY}`) : path;
}

/**
 * Moves a base from the old service folder to the new one. Call it only after the person agreed.
 *
 * The old folder is copied, never changed or deleted, so an older version still opens the base. `state.json` is what makes a
 * folder a base, so it is written last: if anything stops halfway, the base still counts as old and the next run starts over.
 * The search index is left out, because the server builds it again.
 */
export async function migrateBase(store: KbStore): Promise<{ copied: number }> {
  if (!(await needsMigration(store))) return { copied: 0 };
  const files = (await walk(store, LEGACY.dir, { includeHistory: true })).filter(
    (f) => f.path !== LEGACY.state && !f.name.startsWith('index.sqlite') && !f.name.endsWith('.tmp'),
  );
  for (const file of files) await copy(store, file.path);

  // The skill copies agents read: write them under the new prefix, then take away the old ones, or agents would list every
  // skill twice. Only copies of skills that are in the library now are removed; any other loam-* folder may be the person's own.
  await applyPlan(store, await planSyncAgentSkills(store));
  const cleanup = newPlan();
  for (const dir of agentSkillDirs((await loadSkills(store)).skills).keys()) {
    const oldDir = `${LEGACY.skillPrefix}${dir.slice(AGENT_SKILL_PREFIX.length)}`;
    for (const root of AGENT_SKILL_ROOTS) await stage(cleanup, store, agentSkillFile(root, oldDir), null);
  }
  const readme = await readOrNull(store, FILE.readme);
  if (readme !== null) {
    await stage(cleanup, store, FILE.readme, readme.replaceAll(`\`${LEGACY.dir}/`, `\`${DIR.service}/`).replaceAll(`\`${LEGACY.skillPrefix}\``, `\`${AGENT_SKILL_PREFIX}\``));
  }
  await applyPlan(store, cleanup);

  await copy(store, LEGACY.state);
  return { copied: files.length + 1 };
}

async function copy(store: KbStore, from: string): Promise<void> {
  const text = await store.readFile(from);
  const to = newPath(from);
  await store.writeFile(to, text);
  if ((await store.readFile(to)) !== text) throw new LoamError(`${from} could not be copied to ${to}. Nothing was removed from ${LEGACY.dir}. Try again.`);
}
