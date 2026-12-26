import { AGENT_SKILL_PREFIX, AGENT_SKILL_ROOTS, DIR, FILE, LEGACY, REPO_URL } from './constants';
import { parseDoc } from './frontmatter';
import { planUpdateProtocol } from './ops-protocol';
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

const OLD_TOOL = new RegExp(`\\b${LEGACY.toolPrefix}(?=[a-z])`, 'g');
/** The product name in a sentence, not as a folder in a path such as ~/Documents/Loam. */
const OLD_NAME = new RegExp(`(?<![\\w/\\\\])${LEGACY.name}\\b(?![/\\\\])`, 'g');
const renameTools = (text: string): string => text.replace(OLD_TOOL, 'memigo_');
const renameProduct = (text: string): string => renameTools(text).replaceAll(LEGACY.repoUrl, REPO_URL).replace(OLD_NAME, 'Memigo');

/**
 * Skills the product built for the person can name its tools, and those have new names now. An imported skill is someone
 * else's text and stays byte for byte as it is.
 */
async function planRenameToolsInSkills(store: KbStore) {
  const plan = newPlan();
  for (const dir of [DIR.skills, DIR.processes]) {
    for (const file of await walk(store, dir)) {
      if (file.name !== 'SKILL.md') continue;
      const text = await store.readFile(file.path);
      const renamed = renameTools(text);
      if (renamed === text || isImported(text)) continue;
      await stage(plan, store, file.path, renamed);
    }
  }
  return plan;
}

/** A header that cannot be read says nothing about where the skill came from, so it counts as someone else's. */
function isImported(text: string): boolean {
  try {
    return parseDoc(text).data.source === 'imported';
  } catch {
    return true;
  }
}

/**
 * Moves a base from the old service folder to the new one. Call it only after the person agreed.
 *
 * The old folder is copied, never changed or deleted, so an older version still opens the base. `state.json` is what makes a
 * folder a base, so it is written last: if anything stops halfway, the base still counts as old and the next run starts over.
 * The search index is left out, because the server builds it again.
 *
 * The tools were renamed together with the product, so every text an agent follows is brought up to date too: AGENTS.md, the
 * interview script, README.md and the skills the product made. The previous versions stay in the history.
 */
export async function migrateBase(store: KbStore): Promise<{ copied: number }> {
  if (!(await needsMigration(store))) return { copied: 0 };
  const files = (await walk(store, LEGACY.dir, { includeHistory: true })).filter(
    (f) => f.path !== LEGACY.state && !f.name.startsWith('index.sqlite') && !f.name.endsWith('.tmp'),
  );
  for (const file of files) await copy(store, file.path);
  await applyPlan(store, await planRenameToolsInSkills(store));

  // The skill copies agents read: write them under the new prefix, then take away the old ones, or agents would list every
  // skill twice. Only copies of skills that are in the library now are removed; any other loam-* folder may be the person's own.
  await applyPlan(store, await planSyncAgentSkills(store));
  const cleanup = newPlan();
  for (const dir of agentSkillDirs((await loadSkills(store)).skills).keys()) {
    const oldDir = `${LEGACY.skillPrefix}${dir.slice(AGENT_SKILL_PREFIX.length)}`;
    for (const root of AGENT_SKILL_ROOTS) await stage(cleanup, store, agentSkillFile(root, oldDir), null);
  }
  await applyPlan(store, cleanup);

  const texts = await planUpdateProtocol(store);
  const interview = await readOrNull(store, FILE.interview);
  if (interview !== null) await stage(texts, store, FILE.interview, renameProduct(interview));
  const readme = await readOrNull(store, FILE.readme);
  if (readme !== null) {
    await stage(texts, store, FILE.readme, renameProduct(readme).replaceAll(`\`${LEGACY.dir}/`, `\`${DIR.service}/`).replaceAll(`\`${LEGACY.skillPrefix}\``, `\`${AGENT_SKILL_PREFIX}\``));
  }
  await applyPlan(store, texts);

  await copy(store, LEGACY.state);
  return { copied: files.length + 1 };
}

async function copy(store: KbStore, from: string): Promise<void> {
  const text = await store.readFile(from);
  const to = newPath(from);
  await store.writeFile(to, text);
  if ((await store.readFile(to)) !== text) throw new LoamError(`${from} could not be copied to ${to}. Nothing was removed from ${LEGACY.dir}. Try again.`);
}
