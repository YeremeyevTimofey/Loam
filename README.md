<div align="center">

<img src="apps/web/public/logo.svg" width="56" height="56" alt="Memigo">

# Memigo

**Work context for AI agents.**<br>
Answer four short questions about your work. Get a knowledge base on your own computer that your AI agents can actually use, through MCP: any agent that runs MCP servers, such as Claude, Cursor, Codex or Gemini CLI.

[**Download for Claude Desktop**](https://github.com/YeremeyevTimofey/Memigo/releases/latest/download/memigo.mcpb) &nbsp;·&nbsp; [Try the live demo](https://memigo.org/app?demo=1) &nbsp;·&nbsp; [Set up another agent](https://memigo.org/install) &nbsp;·&nbsp; [Report a problem](https://github.com/YeremeyevTimofey/Memigo/issues)

[![CI](https://github.com/YeremeyevTimofey/Memigo/actions/workflows/ci.yml/badge.svg)](https://github.com/YeremeyevTimofey/Memigo/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YeremeyevTimofey/Memigo)](https://github.com/YeremeyevTimofey/Memigo/releases/latest)
[![npm](https://img.shields.io/npm/v/memigo-mcp)](https://www.npmjs.com/package/memigo-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/YeremeyevTimofey/Memigo?style=flat)](https://github.com/YeremeyevTimofey/Memigo/stargazers)
[![Node 22+](https://img.shields.io/badge/node-%E2%89%A522-339933)](https://nodejs.org)
[![MCP server](https://img.shields.io/badge/MCP-server-blue)](https://modelcontextprotocol.io)

<img src="apps/web/public/shots/step-2-processes.png" width="760" alt="Memigo showing five processes with the hours each takes per year">

</div>

---

## What it does

Most people have an AI assistant and still paste the same background into every prompt. Memigo fixes the cause:

1. **Interviews you, through your own agent.** Your agent asks four short questions about your work, one at a time, in about four minutes. Memigo never calls a model itself: no API keys.
2. **Shows what is worth automating.** Your recurring work becomes a map of processes with minutes per run and hours per year, and an honest note on what each one needs.
3. **Keeps everything as plain files you own.** A folder on your disk: your profile, the people, goals and metrics around your work, your processes, examples of good results, corrections, skills.
4. **Learns from your examples and corrections.** Say "remember this correction" once and the next result is right. After a few runs a process is marked stable.
5. **Scans skills from other people before they are added.** It points out anything that deletes files, sends data out, asks for passwords or tries to change how your AI behaves, and you decide. Whatever an imported skill says, it can never write to your folder or use the network.

No server, no account, nothing leaves your computer.

## Get started

**1. Connect your AI agent.** Memigo works with any agent that can run a local [MCP](https://modelcontextprotocol.io) server. You do not need a terminal:

| Your agent | What to do |
|---|---|
| **Claude Desktop** | [**Download memigo.mcpb**](https://github.com/YeremeyevTimofey/Memigo/releases/latest/download/memigo.mcpb) and double-click it. Choose an empty folder when Claude asks. The file downloads straight from this repository's releases, and nothing else needs installing |
| **Claude Code, Codex, Cursor, VS Code, Gemini CLI, Windsurf, Cline and others** | Send your agent this message: `Set up Memigo for me. Follow the instructions at https://memigo.org/llms-install.md and ask me before you change anything.` It finds your folder, adds Memigo to its settings and checks that it works, asking you first |
| **ChatGPT, Gemini (website and app), claude.ai** | **Copy for any chat** in the app: a process or skill as text to paste. Read-only: these chats cannot run a local server |

**2. Tell your agent:** `Run my Memigo onboarding interview`. Four short questions, about four minutes. If your folder is new, your agent asks first and sets it up itself. Then ask for your work in plain words, for example `Do my weekly client report`.

**3. Optional: open the app** at [memigo.org/app](https://memigo.org/app) in Chrome or Edge to see your processes and the hours each takes, and to edit with every change shown first. (Want to look first? [Open the demo](https://memigo.org/app?demo=1); it works in any browser.)

<details>
<summary>Set an agent up by hand (for technical users)</summary>

You need [Node](https://nodejs.org) 22 or newer (`node --version`). Replace `<path>` with the full path of your folder.

| Agent | Command |
|---|---|
| **Claude Code** | `claude mcp add --transport stdio --scope user memigo -- npx -y memigo-mcp --folder <path>` |
| **Codex** | `codex mcp add memigo -- npx -y memigo-mcp --folder <path>` |
| **Cursor** · **VS Code (Copilot)** | One-click install links in the app |
| **Gemini CLI** · **Windsurf** · others | A few lines in the agent's MCP config |

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=memigo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIm1lbWlnby1tY3AiLCItLWZvbGRlciIsIn4vTWVtaWdvIl19)

That button is for Mac and Linux with your folder at `~/Memigo`. For another folder, or on Windows, use the app's **Connect your agent** screen, which writes the exact command or config for your agent and your folder, and the [install guide](https://memigo.org/install) shows them step by step. The same instructions your agent follows are in [llms-install.md](llms-install.md).

</details>

> **Chats on a website or in an app** (ChatGPT, Gemini, claude.ai) cannot run a local server. Open a process or a skill in the app and press **Copy for any chat**: you see exactly what will be copied and how long it is, and paste it into the chat. It is a one-way copy; the text contains your latest example and corrections, and imported skills are wrapped as data. Any agent that opens the folder can also read it: `AGENTS.md` is read natively by Codex, Cursor, Copilot and Windsurf, and Memigo adds `GEMINI.md` for Gemini CLI and copies your skills to `.claude/skills` and `.agents/skills`, where Claude Code, Cursor, Codex, Gemini CLI, Copilot and others look for them.

<details>
<summary>Verify the download</summary>

Every [release](https://github.com/YeremeyevTimofey/Memigo/releases) publishes `memigo.mcpb.sha256` next to the file and a GitHub build attestation:

```bash
shasum -a 256 memigo.mcpb          # compare with memigo.mcpb.sha256
gh attestation verify memigo.mcpb --repo YeremeyevTimofey/Memigo
```

</details>

## See it on an example

The demo is a fictional account manager, Sarah, at a 20-person marketing agency. [Open her knowledge base](https://memigo.org/app?demo=1) to see:

- **5 processes** as pipelines of steps, about **150 hours a year** in all, with how much of each an agent can do.
- A weekly report refined by **4 corrections** until it was marked *stable*.
- Two skills made on request from one process (one for all of it, one for two steps), and one imported skill with a safety scan and an agent review.
- A profile map: the people, clients, goals and terms around her work.

## Private and safe by design

| Claim | How it is checked |
|---|---|
| Your data never leaves your machine | The app page ships a Content-Security-Policy with `connect-src 'none'`; tests record every request; a static audit ([`scripts/check-rules.mjs`](scripts/check-rules.mjs)) finds no network calls in the app, the server or the core |
| No account, no server | The site is static files; there is no backend dependency |
| Other people's skills are checked | One scanner ([`scanner.ts`](packages/loam-core/src/scanner.ts)), shared by the app and the server, tested against [malicious skills](packages/loam-core/test/fixtures/malicious) for every high-risk category, look-alike letters, hidden characters and more |
| A review never grants anything | The agent's verdict is information only; it is not used in any access decision |
| "Copy for any chat" is one-way | It shows the exact text first, flags anything that looks like a key or a password, wraps imported skills as data, and a static rule forbids any write in that code ([`chat-context.ts`](packages/loam-core/src/chat-context.ts)) |
| The extension only touches your folder | Paths are normalised and checked again through symlinks ([`node-store.ts`](apps/mcp-server/src/node-store.ts)); tests try `../`, absolute paths and links |

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#privacy-each-claim-and-how-it-is-checked). Found a hole in the scanner? Please read [SECURITY.md](SECURITY.md) and [report it privately](https://github.com/YeremeyevTimofey/Memigo/security/advisories/new).

## Repository

| Folder | What is in it |
|---|---|
| [`apps/web/`](apps/web) | landing page, install guide, the app (React), [sample knowledge base](apps/web/src/demo-data/kb) |
| [`apps/mcp-server/`](apps/mcp-server) | the MCP server, packed as `memigo.mcpb` (Claude Desktop) and as the npm package [`memigo-mcp`](https://www.npmjs.com/package/memigo-mcp) |
| [`packages/loam-core/`](packages/loam-core) | schema, scanner, processes and skills, context: shared by the app and the server |
| [`e2e/`](e2e) · [`scripts/`](scripts) | browser tests (Chromium, Firefox, WebKit) and build tooling |
| [`docs/`](docs) | architecture, development, publishing, acceptance criteria |
| [`site.config.json`](site.config.json) | every address (domain, repository, package name) in one place |

Quick start for developers (Node 22+):

```bash
npm install
npm run dev          # landing page, install guide and app at http://localhost:5173
npm run verify       # types, tests, build, rules audit, both packages, browser tests
```

More: [development guide](docs/DEVELOPMENT.md) · [architecture](docs/ARCHITECTURE.md) · [publishing](docs/PUBLISHING.md) · [acceptance criteria](docs/acceptance.md) · [contributing](CONTRIBUTING.md).

## Help

- **Something not working, or an idea?** [Open an issue](https://github.com/YeremeyevTimofey/Memigo/issues) and say which agent and which computer you use.
- **A security problem?** [Report it privately](https://github.com/YeremeyevTimofey/Memigo/security/advisories/new); please do not open a public issue for something exploitable.
- **Want to contribute?** Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE). The Geist typeface is under the SIL Open Font License (`apps/web/public/fonts/OFL.txt`).
