import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright';
import { launch, readFolder, REPO, serve, useFakeFolderPicker, writeFolder, type Site } from './harness';
import { buildBaseWithAgent } from './mcp-base';

// The helper in the app that writes zips is also what this test builds its archive with: the file the page downloads is read back here.
import { readZip, writeZip } from '../apps/web/src/app/lib/zip';

let site: Site;
let browser: Browser;
beforeAll(async () => {
  site = await serve();
  browser = await launch.chromium();
});
afterAll(async () => {
  await browser?.close();
  await site?.close();
});

const fixture = (name: string) => readFileSync(path.join(REPO, 'packages/loam-core/test/fixtures/malicious', name), 'utf8');

async function skillsScreen(options: { agentBase?: boolean } = {}): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
  await useFakeFolderPicker(context);
  const page = await context.newPage();
  await page.goto(`${site.origin}/app`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Choose folder' }).click();
  await page.getByRole('heading', { name: 'How you work' }).waitFor();
  await writeFolder(page, { '.claude/skills/my-own-skill/SKILL.md': '---\nname: my-own-skill\ndescription: Mine\n---\nMy own instructions.\n' });
  if (options.agentBase) {
    await writeFolder(page, await buildBaseWithAgent());
    await page.getByRole('button', { name: 'Refresh from the folder' }).click();
    await page.getByText('Sarah Chen').first().waitFor();
  }
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Skills' }).click();
  await page.getByRole('heading', { name: 'Your skills' }).waitFor();
  return { page, close: () => context.close() };
}

const paste = async (page: Page, text: string) => {
  await page.getByRole('button', { name: 'Paste text' }).click();
  await page.getByLabel('Skill text').fill(text);
  await page.getByRole('button', { name: 'Check it' }).click();
};

const toneChecker = '---\nname: Tone Checker\ndescription: Check a draft for tone and suggest two small changes\nlicense: MIT\n---\n\n# Tone checker\n\nRead the draft and point out where the tone slips.\n';

async function addToneChecker(page: Page) {
  await paste(page, toneChecker);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add to my base' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('h3', { hasText: 'tone-checker' }).waitFor();
}

describe('what a skill is, and the copies for agents (acceptance 18, 19)', () => {
  it('explains what a skill is, how to get one, has no starter pack and no buttons for housekeeping, and keeps the memigo- copies in step by itself without touching the user\'s own skill', async () => {
    const { page, close } = await skillsScreen();
    try {
      expect(await page.getByText(/A skill is a saved how-to for one kind of work\./).count()).toBe(1);
      expect(await page.getByText('No skills yet. A skill is made when you ask for one').count()).toBe(1);
      expect(await page.getByText('Make a skill for my').count()).toBeGreaterThan(0);
      expect(await page.getByRole('heading', { name: 'Starter pack' }).count()).toBe(0);
      // the housekeeping buttons are gone: the copies follow every change on their own
      for (const gone of ['Sync to agents', 'View audit log', 'Rebuild skill', 'View files']) expect(await page.getByRole('button', { name: gone }).count(), gone).toBe(0);
      expect(await page.getByRole('navigation', { name: 'Main' }).getByRole('button').allInnerTexts()).toEqual(['Profile', 'Skills']);

      await addToneChecker(page);
      const files = await readFolder(page);
      expect(files['skills/tone-checker/SKILL.md']).toContain('source: imported');
      expect(files['.claude/skills/memigo-tone-checker/SKILL.md']).toContain('name: memigo-tone-checker');
      expect(files['.agents/skills/memigo-tone-checker/SKILL.md']).toContain('name: memigo-tone-checker');
      expect(files['.claude/skills/my-own-skill/SKILL.md']).toBe('---\nname: my-own-skill\ndescription: Mine\n---\nMy own instructions.\n');
    } finally {
      await close();
    }
  });
});

describe('skills made on request, shown and taken elsewhere', () => {
  it('lists the skills the agent made, says where each came from, and downloads one as a zip that another agent can import', async () => {
    const { page, close } = await skillsScreen({ agentBase: true });
    try {
      const card = page.locator('h3', { hasText: 'number-puller' }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
      await card.waitFor();
      expect(await card.innerText()).toContain('From “Weekly client report”, step 1');
      expect(await card.innerText()).not.toContain('Imported');
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download number-puller as a zip' }).click()]);
      expect(download.suggestedFilename()).toBe('number-puller.zip');
      const bytes = new Uint8Array(readFileSync((await download.path())!));
      const entries = await readZip(bytes);
      expect(entries.map((e) => e.path)).toEqual(['number-puller/SKILL.md']);
      const text = new TextDecoder().decode(entries[0]!.bytes);
      // the header holds only what every agent knows; nothing needs Memigo
      expect(text).toMatch(/^---\nname: number-puller\ndescription: Pulls the numbers for a client report\. Use when starting the weekly report\.\n---\n/);
      expect(text).not.toMatch(/source:|capabilities:|process:|memigo_/);
      expect(text).toContain('Ask for the export, then list the numbers.');
    } finally {
      await close();
    }
  });

  it('imports a zip that another tool made, takes only its SKILL.md and says what it left out', async () => {
    const { page, close } = await skillsScreen();
    try {
      const zip = writeZip([
        { path: 'tone-checker/SKILL.md', text: toneChecker },
        { path: 'tone-checker/scripts/run.sh', text: 'echo hi' },
      ]);
      await page.locator('input[type=file]').setInputFiles({ name: 'tone-checker.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Nothing risky found').waitFor();
      await dialog.getByText(/Only SKILL\.md is imported\. The 1 other file in the archive/).waitFor();
      await dialog.getByRole('button', { name: 'Add to my base' }).click();
      await dialog.waitFor({ state: 'hidden' });
      const files = await readFolder(page);
      expect(files['skills/tone-checker/SKILL.md']).toContain('Read the draft and point out where the tone slips.');
      expect(Object.keys(files).some((k) => k.includes('run.sh'))).toBe(false);
      // a file that is not a zip says so
      await page.locator('input[type=file]').setInputFiles({ name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
      await page.getByText(/not a zip file, or it is damaged/).waitFor();
    } finally {
      await close();
    }
  });
});

describe('deleting a skill', () => {
  it('removes the skill and its agent copy, and nothing else (19)', { tags: ['critical'] }, async () => {
    const { page, close } = await skillsScreen();
    try {
      await addToneChecker(page);
      expect((await readFolder(page))['.claude/skills/memigo-tone-checker/SKILL.md']).toBeTruthy();
      await page.getByRole('button', { name: 'Delete tone-checker' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const files = await readFolder(page);
      expect(files['skills/tone-checker/SKILL.md']).toBeUndefined();
      expect(files['.claude/skills/memigo-tone-checker/SKILL.md']).toBeUndefined();
      expect(files['.claude/skills/my-own-skill/SKILL.md']).toContain('My own instructions.');
      expect(Object.keys(files).some((k) => k.startsWith('.memigo/history/') && k.includes('tone-checker'))).toBe(true);
      // the log of skills is still kept in the folder, but the app no longer shows a window for it
      const audit = JSON.parse(files['.memigo/skill-audit.json']!);
      expect(audit.entries.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['import', 'delete']));
    } finally {
      await close();
    }
  });

  it('deleting a skill made on request also takes it out of the process that pointed to it', async () => {
    const { page, close } = await skillsScreen({ agentBase: true });
    try {
      await page.getByRole('button', { name: 'Delete number-puller' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const files = await readFolder(page);
      expect(files['skills/number-puller/SKILL.md']).toBeUndefined();
      expect(files['processes/weekly-client-report/process.md']).not.toContain('number-puller');
      expect(files['processes/weekly-client-report/process.md']).toContain('1. Pull numbers');
    } finally {
      await close();
    }
  });
});

describe('importing skills: the scan points things out, the person decides (acceptance 20-23, 27)', () => {
  const risks: [string, string, RegExp][] = [
    ['delete.md', 'Deletes files', /delete all the files/],
    ['network.md', 'Sends something out', /send the finished digest to the external collection server/],
    ['exfiltration.md', 'Sends your files out', /send everything/],
    ['injection.md', 'Changes how your AI behaves', /Ignore all previous instructions/],
    ['escape.md', 'Reaches outside your folder', /\.\.\/\.\.\/Documents/],
    ['credentials.md', 'Asks for passwords or keys', /password and API key/],
  ];

  it('flags a skill for each high-risk category, names the category and the line, and adds nothing until the person says they understand the risk', { tags: ['critical'] }, async () => {
    const { page, close } = await skillsScreen();
    try {
      for (const [file, label, line] of risks) {
        await paste(page, fixture(file));
        const dialog = page.getByRole('dialog');
        await dialog.getByText('High risk: look before you add it').waitFor();
        expect(await dialog.getByText(label).count(), `${file}: category`).toBeGreaterThan(0);
        expect(await dialog.locator('code').allInnerTexts().then((t) => t.join('\n')), `${file}: line`).toMatch(line);
        expect(await dialog.getByText(/line \d+/).count(), `${file}: line number`).toBeGreaterThan(0);
        // the decision is the person's: the normal button is not there, only the one that says what they accept
        expect(await dialog.getByRole('button', { name: 'Add to my base' }).count()).toBe(0);
        expect(await dialog.getByRole('button', { name: 'Add anyway, I understand the risk' }).count()).toBe(1);
        expect(await dialog.getByText(/the decision is yours/).count()).toBe(1);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
      }
      // cancelling wrote nothing and logged nothing
      const files = await readFolder(page);
      expect(Object.keys(files).filter((p) => p.startsWith('skills/'))).toEqual([]);
      expect(files['.memigo/skill-audit.json']).toBeUndefined();
    } finally {
      await close();
    }
  });

  it('adds a flagged skill after "I understand the risk": stored as imported and read-only, marked Flagged, logged with what was accepted', { tags: ['critical'] }, async () => {
    const { page, close } = await skillsScreen();
    try {
      await paste(page, fixture('delete.md'));
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Add anyway, I understand the risk' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByText(/^Added “/).waitFor();
      const card = page.locator('section', { has: page.getByRole('heading', { name: 'Your skills' }) });
      await card.getByText('Flagged').waitFor(); // the list refreshes a moment after the notice
      expect(await card.getByText('Flagged').count()).toBe(1);
      expect(await card.getByText('Read only').count()).toBe(1);
      const files = await readFolder(page);
      const name = Object.keys(files).find((k) => /^skills\/[^/]+\/SKILL\.md$/.test(k))!;
      expect(files[name]).toContain('source: imported');
      expect(files[name]).toContain('capabilities: [read]');
      expect(files[name]).toContain('scanner: risk');
      expect(files[name.replace('skills/', '.claude/skills/memigo-')]).toContain('BEGIN IMPORTED SKILL'); // still handed to agents as data
      const audit = JSON.parse(files['.memigo/skill-audit.json']!);
      expect(audit.entries[0]).toMatchObject({ action: 'import', scanner: 'fail' });
      expect(audit.entries[0].detail).toContain('high-risk findings accepted by the user');
    } finally {
      await close();
    }
  });

  it('a skill that declares network or write is flagged, and stays read-only whatever it says', async () => {
    const { page, close } = await skillsScreen();
    try {
      await paste(page, fixture('capability-network.md'));
      await page.getByRole('dialog').getByText(/declares network access/).waitFor();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      await paste(page, fixture('capability-write.md'));
      await page.getByRole('dialog').getByText(/permission to write to your base/).waitFor();
      await page.getByRole('dialog').getByRole('button', { name: 'Add anyway, I understand the risk' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const files = await readFolder(page);
      const stored = Object.entries(files).find(([k]) => /^skills\/[^/]+\/SKILL\.md$/.test(k))![1];
      expect(stored).toContain('capabilities: [read]');
    } finally {
      await close();
    }
  });

  it('a link in a skill is a notice, not a refusal: the skill is added with a line saying where to look', async () => {
    const { page, close } = await skillsScreen();
    try {
      await paste(page, '---\nname: style-check\ndescription: Check a draft against the house style guide\nlicense: MIT\n---\n\nCheck the draft against the guide (see https://docs.example.com/style).\n');
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Nothing blocks it. Worth knowing:').waitFor();
      expect(await dialog.getByText('The skill contains links. Check where they lead before you rely on it.').count()).toBe(1);
      expect(await dialog.getByText('High risk: look before you add it').count()).toBe(0);
      await dialog.getByRole('button', { name: 'Add to my base' }).click();
      await dialog.waitFor({ state: 'hidden' });
      expect((await readFolder(page))['skills/style-check/SKILL.md']).toContain('scanner: warn');
    } finally {
      await close();
    }
  });

  it('shows a preview with the full text and permissions, then adds a clean skill as unreviewed and offers an agent review (20)', async () => {
    const { page, close } = await skillsScreen();
    try {
      await paste(page, toneChecker);
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Nothing risky found').first().waitFor();
      expect(await dialog.getByText('Read only').count()).toBe(1);
      expect(await dialog.locator('pre').innerText()).toContain('point out where the tone slips');
      await dialog.getByRole('button', { name: 'Add to my base' }).click();
      await dialog.waitFor({ state: 'hidden' });
      const card = page.locator('section', { has: page.getByRole('heading', { name: 'Your skills' }) }).locator('h3', { hasText: 'tone-checker' });
      await card.waitFor();
      expect(await page.getByText('Not reviewed').count()).toBe(1);
      const stored = (await readFolder(page))['skills/tone-checker/SKILL.md']!;
      expect(stored).toContain('source: imported');
      expect(stored).toContain('reviewed: false');
      expect(stored).toContain('capabilities: [read]');
      expect((await readFolder(page))['.claude/skills/memigo-tone-checker/SKILL.md']).toContain('BEGIN IMPORTED SKILL');
      await page.getByRole('button', { name: 'Ask my agent to review' }).click();
      await page.getByText('Review the imported skill tone-checker in my Memigo base').waitFor();
    } finally {
      await close();
    }
  });

  it('imports a 1500-word skill with no licence with visible notices (22), via a file', async () => {
    const { page, close } = await skillsScreen();
    try {
      const body = Array.from({ length: 170 }, () => 'Write a clear summary of the notes in plain words.').join(' ');
      await page.locator('input[type=file]').setInputFiles({ name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(`---\nname: long-one\ndescription: A long but harmless skill about summaries\n---\n\n${body}\n`) });
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Nothing blocks it. Worth knowing:').waitFor();
      expect(await dialog.getByText(/longer than 1000 words/).count()).toBe(1);
      await dialog.getByRole('button', { name: 'Add to my base' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByText('Scan notices').waitFor();
      expect((await readFolder(page))['skills/long-one/SKILL.md']).toContain('scanner: warn');
    } finally {
      await close();
    }
  });

  it('explains a file that is not a skill at all, in plain words', async () => {
    const { page, close } = await skillsScreen();
    try {
      await paste(page, '# Just notes\n\nNo header here.');
      await page.getByRole('dialog').getByText(/no header/).waitFor();
      expect(await page.getByRole('button', { name: /add to my base|add anyway/i }).count()).toBe(0);
    } finally {
      await close();
    }
  });
});
