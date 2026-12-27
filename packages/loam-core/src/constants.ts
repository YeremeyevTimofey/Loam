export const SCHEMA_VERSION = 1;

/** Word budgets from the spec (§5). Enforced by Context Lint. */
export const BUDGET_WORDS = {
  profile: 400,
  process: 600,
  agents: 500,
  skill: 1000,
} as const;

/** Runs per year for fixed frequencies (§9). Ad-hoc processes carry their own `runs_per_year`. */
export const RUNS_PER_YEAR = { daily: 250, weekly: 50, monthly: 12 } as const;

export const FREQUENCIES = ['daily', 'weekly', 'monthly', 'ad-hoc'] as const;
export const AUTOMATIONS = ['ready', 'needs-access', 'manual-only'] as const;
export const CAPABILITIES = ['read', 'write', 'network'] as const;
/** `created`: written on the person's command (from a process or from scratch). `generated`: built by older versions of Memigo for every process. `starter`: shipped with older versions. */
export const SKILL_SOURCES = ['starter', 'imported', 'generated', 'created'] as const;

/** How much of one step an agent can do: `manual` (the person), `partial` (the agent helps), `auto` (the agent does it). */
export const STEP_AUTOS = ['manual', 'partial', 'auto'] as const;

/** From this share of a process that can be automated, the agent offers (once, never on its own) to make a skill. */
export const SKILL_OFFER_PERCENT = 90;

/**
 * Said next to the process or skill an agent is about to write from. Testing a real agent showed it turning the person's own
 * deadline ("sent on Friday by 17:00") into a promise to the client ("you will get the next report on Friday").
 */
export const NO_PROMISES =
  'If you write a message or report for the user: deadlines and checks here are their own working rules, not news for the reader. Do not promise or announce anything for them that they did not say. If a next step is needed and they gave none, suggest one below the draft, not inside it.';

/** A process is `stable` after more than this many runs ... */
export const STABLE_MIN_RUNS = 5;
/** ... when none of its last this-many runs needed a correction. */
export const STABLE_CLEAN_RUNS = 3;

/** Every N-th new correction the server suggests rebuilding the process skill. */
export const REGENERATE_EVERY = 3;

/** Files older than this (days) are flagged for daily/weekly processes. */
export const STALE_DAYS = 30;

/** Hard cap on imported skill size. Anything bigger is refused before scanning. */
export const MAX_SKILL_BYTES = 100_000;
/** Cap for a single note written by an agent. */
export const MAX_NOTE_BYTES = 200_000;
/** Newest corrections turned into rules in a generated skill. */
export const MAX_SKILL_RULES = 25;

export const DIR = {
  processes: 'processes',
  skills: 'skills',
  context: 'context',
  templates: 'context/templates',
  agentSkills: '.claude/skills',
  agentsSkills: '.agents/skills',
  service: '.memigo',
  history: '.memigo/history',
} as const;

export const FILE = {
  readme: 'README.md',
  agents: 'AGENTS.md',
  claude: 'CLAUDE.md',
  gemini: 'GEMINI.md',
  profile: 'profile.md',
  glossary: 'context/glossary.md',
  entities: 'context/entities.md',
  people: 'context/people.md',
  goals: 'context/goals.md',
  metrics: 'context/metrics.md',
  state: '.memigo/state.json',
  interview: '.memigo/interview.json',
  index: '.memigo/index.sqlite',
  lintReport: '.memigo/lint-report.json',
  audit: '.memigo/skill-audit.json',
} as const;

/**
 * Where agents that read files look for skills. `.claude/skills` is read by Claude Code (and VS Code Copilot, OpenCode);
 * `.agents/skills` is the shared convention read by Codex, Cursor, Gemini CLI, Copilot, Windsurf and others.
 * Memigo keeps a copy in both.
 */
export const AGENT_SKILL_ROOTS = ['.claude/skills', '.agents/skills'] as const;

/** Prefix of every folder Memigo owns inside the agent skill folders. Other folders there belong to the user. */
export const AGENT_SKILL_PREFIX = 'memigo-';

/** Names used by bases made before the product was renamed. Only read: to recognise such a base and to move it (migrate.ts). */
export const LEGACY = { dir: '.loam', history: '.loam/history', state: '.loam/state.json', skillPrefix: 'loam-', toolPrefix: 'loam_', name: 'Loam', repoUrl: 'https://github.com/YeremeyevTimofey/Loam' } as const;

/** Folders the product manages itself, the old service folder included: agents never write there, and lint does not read them. */
const MANAGED_DIRS = [DIR.service, LEGACY.dir, '.claude', '.agents'] as const;
export const isManagedPath = (path: string): boolean => MANAGED_DIRS.some((dir) => path.startsWith(`${dir}/`));

/** Marker left in template files. Context Lint reports any file that still contains it. */
export const PLACEHOLDER = 'Not filled in yet';

/** The sentence every generated skill ends with. Ignored by the duplicate check. */
export const NO_INVENTING =
  'Do not invent facts, names or numbers that are not in the knowledge base or in the user\'s message.';

/**
 * The one rule that keeps a draft to what the person gave: no invented people, dates, numbers or promises. Found by testing real
 * agents (they gave a colleague work nobody had given them, and wrote "I'll check" for the user). Said once for a pasted chat text
 * (first person) and once for the MCP server's instructions (an agent). The agent's rule names drafts and reports, because the same
 * agent runs the interview, where it is asked to guess how often and how long and let the person correct it. It allows calculated
 * numbers: without that, Codex left the cost per lead out of a report. Short on purpose: it is read on every request.
 */
export const SOURCE_RULE_CHAT = 'Use only names, dates, numbers and promises that are in my task or this text; otherwise leave them out. Never promise or assign work for me.';
export const SOURCE_RULE_AGENT = "In drafts and reports, use only names, dates, numbers and promises from the user's task or the files you read, plus numbers calculated from them; otherwise leave them out. Never promise or assign work for the user.";

/** Where people open the app. Used in messages for people and agents. */
export const APP_URL = 'https://memigo.org/app';

/** The public repository: source, documentation and the place to report a problem. Checked against site.config.json by `npm run check:rules`. */
export const REPO_URL = 'https://github.com/YeremeyevTimofey/Memigo';
