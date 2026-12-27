import os from 'node:os';

/** The repository address is set when the server is built; from source (tests) there is none, and the line is left out. */
export const REPO = process.env.MEMIGO_REPO;

export const usage = (repo: string | undefined = REPO): string => `Memigo MCP server — gives your AI agent access to your Memigo knowledge base.

Usage:
  memigo-mcp --folder <path>     Start the server for the folder you set up in the Memigo app
  memigo-mcp --check --folder <path>
                               Check that Node, the folder and search work, then exit
  memigo-mcp --version | --help

The folder can also be given with the MEMIGO_FOLDER environment variable.
Your agent starts this server for you: add it to the agent's MCP settings (Memigo app → Connect your agent).${repo ? `\n\nSource, documentation and issues: ${repo}` : ''}`;

export const USAGE = usage();

export type Cli =
  | { kind: 'run'; folder: string | undefined }
  | { kind: 'check'; folder: string | undefined }
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'error'; message: string };

/** Quotes some launchers leave around a path, and ~ for the home folder (JSON configs never expand it). */
export function resolveFolderInput(raw: string | undefined, home: string = os.homedir()): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1).trim();
  if (value === '') return undefined;
  if (value === '~') return home;
  if (value.startsWith('~/') || value.startsWith('~\\')) return `${home}${value.slice(1)}`;
  return value;
}

export function parseCli(argv: string[], env: Record<string, string | undefined> = {}): Cli {
  let folder: string | undefined;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') return { kind: 'help' };
    if (arg === '--version' || arg === '-v') return { kind: 'version' };
    if (arg === '--check') check = true;
    else if (arg === '--folder' || arg === '-f') {
      const next = argv[++i];
      if (next === undefined || next.startsWith('--')) return { kind: 'error', message: `${arg} needs a path, for example: ${arg} ~/Memigo` };
      folder = next;
    } else if (arg.startsWith('--folder=')) folder = arg.slice('--folder='.length);
    else if (!arg.startsWith('-') && folder === undefined) folder = arg;
    else return { kind: 'error', message: `Unknown option "${arg}".` };
  }
  // LOAM_FOLDER is the name from before the product was renamed; a configuration that still has it keeps working.
  const resolved = resolveFolderInput(folder ?? env.MEMIGO_FOLDER ?? env.LOAM_FOLDER);
  return check ? { kind: 'check', folder: resolved } : { kind: 'run', folder: resolved };
}
