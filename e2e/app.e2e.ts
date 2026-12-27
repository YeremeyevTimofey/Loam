import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, BrowserContext, Page } from 'playwright';
import { launch, readFolder, serve, trackForeignRequests, useFakeFolderPicker, writeFolder, type Site } from './harness';
import { buildBaseWithAgent } from './mcp-base';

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

async function fresh(options: { picker?: boolean } = {}): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (options.picker !== false) await useFakeFolderPicker(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

/** Opens /app, chooses the (fake) folder and waits for the profile. */
async function openFolder(page: Page): Promise<void> {
  await page.goto(`${site.origin}/app`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Choose folder' }).click();
  await page.getByRole('heading', { name: 'How you work' }).waitFor();
}

/** Loads a base written by an agent into the folder and presses Refresh. */
async function loadAgentBase(page: Page): Promise<Record<string, string>> {
  const files = await buildBaseWithAgent();
  await writeFolder(page, files);
  await page.getByRole('button', { name: 'Refresh from the folder' }).click();
  return files;
}

describe('first run with a real folder (acceptance 2, 3, 5)', () => {
  it('creates the structure of §5 in an empty folder and remembers the folder after a reload', { tags: ['critical'] }, async () => {
    const { context, page, errors } = await fresh();
    try {
      await openFolder(page);
      const files = await readFolder(page);
      for (const f of ['README.md', 'AGENTS.md', 'CLAUDE.md', 'profile.md', 'context/glossary.md', 'context/entities.md', '.memigo/interview.json', '.memigo/state.json']) {
        expect(files[f], f).toBeTruthy();
      }
      expect(files['CLAUDE.md']).toBe('@AGENTS.md\n');
      expect(files['AGENTS.md']).toContain('Reading order (token discipline)');
      expect(files['README.md']).toContain('Your Memigo knowledge base');
      expect(files['profile.md']).toContain('Not filled in yet');
      expect(JSON.parse(files['.memigo/interview.json']!).stages.map((s: { id: string }) => s.id)).toEqual(['you', 'tasks', 'focus', 'voice', 'summary']);
      // empty state explains the next step, and the connect block shows the interview line
      expect(await page.getByRole('heading', { name: 'Connect your agent' }).isVisible()).toBe(true);
      expect(await page.getByText('Run my Memigo onboarding interview').first().isVisible()).toBe(true);
      expect(await page.getByRole('link', { name: 'Download memigo.mcpb' }).getAttribute('href')).toMatch(/memigo\.mcpb$/);
      // reload: the folder is remembered
      await page.reload({ waitUntil: 'networkidle' });
      const cont = page.getByRole('button', { name: /Continue with Memigo/ });
      await cont.waitFor();
      await cont.click();
      await page.getByRole('heading', { name: 'How you work' }).waitFor();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it('asks before it updates a folder made by an older version, changes nothing on Cancel, and keeps the old folder', { tags: ['critical'] }, async () => {
    const { context, page, errors } = await fresh();
    try {
      await page.goto(`${site.origin}/app`, { waitUntil: 'networkidle' });
      const files = await buildBaseWithAgent();
      const old = Object.fromEntries(Object.entries(files).map(([p, text]) => [p.replace(/^\.memigo\//, '.loam/').replace('/skills/memigo-', '/skills/loam-'), text]));
      await writeFolder(page, old);
      const choose = page.getByRole('button', { name: 'Choose folder' });
      await choose.click();
      const dialog = page.getByRole('dialog', { name: 'Update this folder?' });
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      expect(await readFolder(page)).toEqual(old);
      await choose.click();
      await dialog.getByRole('button', { name: 'Update folder' }).click();
      await page.getByRole('heading', { name: 'How you work' }).waitFor();
      const after = await readFolder(page);
      expect(after['.memigo/state.json']).toBe(old['.loam/state.json']);
      expect(after['.loam/state.json']).toBe(old['.loam/state.json']);
      expect(after['.claude/skills/memigo-number-puller/SKILL.md']).toBeTruthy();
      expect(after['.claude/skills/loam-number-puller/SKILL.md']).toBeUndefined();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it('explains what happens before adding files to a folder that already has some, and changes nothing on Cancel', { tags: ['critical'] }, async () => {
    const { context, page } = await fresh();
    try {
      await context.addInitScript(() => undefined);
      await page.goto(`${site.origin}/app`, { waitUntil: 'networkidle' });
      await writeFolder(page, { 'budget.xlsx.txt': 'my files', 'sub/notes.md': 'hello' });
      await page.getByRole('button', { name: 'Choose folder' }).click();
      await page.getByRole('heading', { name: 'This folder already has files' }).waitFor();
      await page.getByRole('button', { name: 'Cancel' }).click();
      expect(Object.keys(await readFolder(page)).sort()).toEqual(['budget.xlsx.txt', 'sub/notes.md']);
      await page.getByRole('button', { name: 'Choose folder' }).click();
      await page.getByRole('button', { name: 'Set up Memigo here' }).click();
      await page.getByRole('heading', { name: 'How you work' }).waitFor();
      const files = await readFolder(page);
      expect(files['budget.xlsx.txt']).toBe('my files');
      expect(files['sub/notes.md']).toBe('hello');
      expect(files['AGENTS.md']).toBeTruthy();
    } finally {
      await context.close();
    }
  });

  it('updates the interview script from the app, after showing what changes (8.1)', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      const files = await readFolder(page);
      const script = JSON.parse(files['.memigo/interview.json']!);
      // an older script in the folder: the app can replace it with the bundled one
      await writeFolder(page, { '.memigo/interview.json': JSON.stringify({ ...script, title: 'Old script', version: 0 }) });
      await page.getByRole('button', { name: 'Refresh from the folder' }).click();
      await page.getByRole('button', { name: 'Fill in by hand' }).waitFor();
      await page.getByRole('button', { name: 'Fill in by hand' }).waitFor();
      // open "Redo interview" via the profile card when the profile is filled; here the card offers it after editing
      await writeFolder(page, { 'profile.md': files['profile.md']!.replace('name: ""', 'name: Test').replace('role: ""', 'role: Tester') });
      await page.getByRole('button', { name: 'Refresh from the folder' }).click();
      await page.getByRole('button', { name: 'Redo interview' }).click();
      // a script from before the newest one: the app offers the newest, and says what changes
      await page.getByRole('button', { name: 'Update interview script' }).click();
      await page.getByRole('heading', { name: 'Update the interview script' }).waitFor();
      expect(await page.getByText('Old script').count()).toBeGreaterThan(0);
      expect((await readFolder(page))['.memigo/interview.json']).toContain('Old script');
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const after = JSON.parse((await readFolder(page))['.memigo/interview.json']!);
      expect(after.title).toBe('Memigo onboarding interview');
      expect(after.version).toBe(7); // the short, open interview that builds the map and the pipelines (version 7)
      // when the script is the newest there is nothing to offer
      await page.getByRole('button', { name: 'Redo interview' }).click();
      await page.getByText('Examples, corrections and run counts of processes you already have are kept.').waitFor();
      expect(await page.getByRole('button', { name: 'Update interview script' }).count()).toBe(0);
    } finally {
      await context.close();
    }
  });

  it('shows a clear message and a link to the demo where folders are not supported (5)', async () => {
    const { context, page } = await fresh({ picker: false });
    try {
      await context.addInitScript(() => {
        delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
      });
      await page.goto(`${site.origin}/app`, { waitUntil: 'networkidle' });
      expect(await page.getByRole('heading', { level: 1 }).innerText()).toContain('can’t open a folder');
      expect(await page.getByRole('link', { name: 'See a filled example' }).getAttribute('href')).toBe('/app?demo=1');
    } finally {
      await context.close();
    }
  });
});

describe('what the agent wrote shows up in the app (acceptance 9, 10, 13, 15)', () => {
  it('shows the profile, the map around the person and the process rows with the right numbers after Refresh', { tags: ['critical'] }, async () => {
    const { context, page, errors } = await fresh();
    try {
      await openFolder(page);
      const files = await loadAgentBase(page);
      expect(Object.keys(files)).toContain('processes/weekly-client-report/examples/good-01.md');
      await page.getByText('Sarah Chen').first().waitFor();
      expect(await page.getByText('Account manager at Northlight').isVisible()).toBe(true);
      // the map: people, clients and systems, goals and metrics, terms
      for (const group of ['People', 'Clients, projects and systems', 'Goals and metrics', 'Terms']) expect(await page.getByRole('heading', { name: group }).count(), group).toBe(1);
      expect(await page.getByRole('button', { name: /Lena Hartmann/ }).isVisible()).toBe(true);
      expect(await page.getByRole('button', { name: /Acme/ }).isVisible()).toBe(true);
      expect(await page.getByRole('button', { name: /MRR/ }).isVisible()).toBe(true);
      // the processes are a quiet list: one row each, with the steps as dots and the hours a year
      const rows = page.locator('main a[href*="process="]');
      expect(await rows.count()).toBe(3);
      const weekly = rows.filter({ hasText: 'Weekly client report' });
      expect(await weekly.innerText()).toMatch(/Weekly · 40 min a run · 33\.3 h a year/);
      expect(await weekly.innerText()).toMatch(/92%/);
      expect(await weekly.getByRole('img', { name: /3 steps: 1 by you, 1 with the agent’s help, 1 done by the agent|3 steps/ }).count()).toBe(1);
      expect(await rows.filter({ hasText: 'Contract negotiation' }).innerText()).toMatch(/18 h a year/);
      expect(await page.getByText(/3 processes take about 75 hours a year/).count()).toBe(1);
      expect(await page.getByRole('heading', { name: 'Connect your agent' }).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it('opens "Edit your profile" with what the file says, so changing one field does not wipe the rest', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.getByText('Sarah Chen').first().waitFor();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe('Sarah Chen');
      expect(await page.getByLabel('Role').inputValue()).toBe('Account manager');
      expect(await page.getByLabel('Company').inputValue()).toBe('Northlight');
      expect(await page.getByLabel('Tools you use every day').inputValue()).toBe('HubSpot, Google Sheets');
      await page.getByLabel('Role').fill('Head of accounts');
      await page.getByRole('button', { name: 'Review changes' }).click();
      await page.getByRole('heading', { name: 'Update your profile' }).waitFor();
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const profile = (await readFolder(page))['profile.md']!;
      expect(profile).toContain('role: Head of accounts');
      expect(profile).toContain('name: Sarah Chen');
      expect(profile).toContain('company: Northlight');
      expect(profile).toContain('tools: [HubSpot, Google Sheets]');
    } finally {
      await context.close();
    }
  });

  it('changes and removes an entry on the map, each with a diff first', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.getByRole('button', { name: /Acme/ }).click();
      expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe('Acme');
      expect(await page.getByLabel('What it is').inputValue()).toBe('client');
      await page.getByLabel('What to keep in mind').fill('Prefers short emails. Sensitive about the spring budget.');
      await page.getByRole('button', { name: 'Review changes' }).click();
      await page.getByRole('heading', { name: /Change “Acme”/ }).waitFor();
      expect(Object.values(await readFolder(page)).join('\n')).not.toContain('spring budget'); // nothing written yet
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      expect((await readFolder(page))['context/entities.md']).toContain('Sensitive about the spring budget');
      expect(await page.getByRole('button', { name: /Acme/ }).innerText()).toContain('spring budget');
      // add one
      await page.getByRole('button', { name: 'Add to People' }).click();
      await page.getByLabel('Name', { exact: true }).fill('Dana Okoye');
      await page.getByLabel('What it is').fill('colleague, paid media');
      await page.getByRole('button', { name: 'Review changes' }).click();
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      expect((await readFolder(page))['context/people.md']).toContain('**Dana Okoye** (colleague, paid media)');
      // remove it again
      await page.getByRole('button', { name: /Dana Okoye/ }).click();
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      expect((await readFolder(page))['context/people.md']).not.toContain('Dana Okoye');
      expect((await readFolder(page))['context/people.md']).toContain('Lena Hartmann');
    } finally {
      await context.close();
    }
  });

  it('adds an example through the preview, keeps the original text, never touches an earlier example (13)', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.locator('main a[href*="process=weekly-client-report"]').click();
      await page.getByRole('heading', { level: 1, name: 'Weekly client report' }).waitFor();
      const before = await readFolder(page);
      await page.getByRole('button', { name: 'Add example' }).click();
      const text = 'Subject: Brightside\n\nBookings up 11%.   Keep   these   spaces.\n';
      await page.getByLabel('Paste the text').fill(text);
      await page.getByRole('button', { name: 'Review and save' }).click();
      // the diff is shown first: nothing written yet
      await page.getByRole('heading', { name: /Add an example to/ }).waitFor();
      expect(await page.getByText('New file').count()).toBeGreaterThan(0);
      expect(await page.getByText('processes/weekly-client-report/examples/good-02.md').count()).toBeGreaterThan(0);
      expect(Object.keys(await readFolder(page)).sort()).toEqual(Object.keys(before).sort());
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const after = await readFolder(page);
      expect(after['processes/weekly-client-report/examples/good-02.md']).toBe(text);
      expect(after['processes/weekly-client-report/examples/good-01.md']).toBe(before['processes/weekly-client-report/examples/good-01.md']);
      // no skill is rewritten behind the person's back: the skill made earlier is untouched
      expect(after['skills/number-puller/SKILL.md']).toBe(before['skills/number-puller/SKILL.md']);
      expect(after['processes/weekly-client-report/SKILL.md']).toBeUndefined();
      // cancel really cancels
      await page.getByRole('button', { name: 'Add example' }).click();
      await page.getByLabel('Paste the text').fill('Another one');
      await page.getByRole('button', { name: 'Review and save' }).click();
      await page.getByRole('button', { name: 'Cancel' }).click();
      expect(Object.keys(await readFolder(page)).filter((k) => k.includes('examples/'))).toHaveLength(2);
    } finally {
      await context.close();
    }
  });

  it('shows a process as a pipeline: who does each step, the skill that covers it, and where a skill would help', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.locator('main a[href*="process=weekly-client-report"]').click();
      await page.getByRole('heading', { level: 1, name: 'Weekly client report' }).waitFor();
      expect(await page.getByText('92%').first().isVisible()).toBe(true);
      const steps = page.getByRole('listitem').filter({ hasText: /Step \d/ });
      expect(await steps.count()).toBe(3);
      expect(await steps.nth(0).innerText()).toMatch(/Pull numbers/);
      expect(await steps.nth(0).innerText()).toMatch(/Skill: number-puller/);
      expect(await steps.nth(1).innerText()).toMatch(/Agent does it/);
      expect(await steps.nth(2).innerText()).toMatch(/You do it/);
      // the agent's reason for a skill sits under the step, with the sentence to say to the agent
      expect(await steps.nth(1).innerText()).toMatch(/A skill would help here/);
      expect(await steps.nth(1).innerText()).toMatch(/Same shape every week; saves about 20 minutes/);
      expect(await steps.nth(1).innerText()).toContain('Make a skill for step 2 of “Weekly client report”');
      // a skill that covers the whole process is a separate suggestion (92% can be automated)
      expect(await page.getByText('About 92% of this can be done by an agent.').isVisible()).toBe(true);
      expect(await page.getByText('Skill for this process: number-puller').count()).toBe(1);
    } finally {
      await context.close();
    }
  });

  it('edits the steps with a diff first, and the skill links and ideas stay with their step', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.locator('main a[href*="process=weekly-client-report"]').click();
      await page.getByRole('heading', { level: 1, name: 'Weekly client report' }).waitFor();
      await page.getByRole('button', { name: 'Edit steps' }).click();
      await page.getByLabel('Step 1', { exact: true }).fill('Pull the numbers from the CRM');
      await page.getByLabel('Who does step 3').selectOption('partial');
      await page.getByRole('button', { name: 'Add a step' }).click();
      await page.getByLabel('Step 4', { exact: true }).fill('Ask Lena to check it');
      await page.getByRole('button', { name: 'Review changes' }).click();
      await page.getByRole('heading', { name: /Edit the steps of/ }).waitFor();
      expect((await readFolder(page))['processes/weekly-client-report/process.md']).not.toContain('Pull the numbers from the CRM'); // nothing written yet
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const file = (await readFolder(page))['processes/weekly-client-report/process.md']!;
      expect(file).toContain('1. Pull the numbers from the CRM [skill: number-puller]');
      expect(file).toContain('2. Write the summary [auto] [idea: Same shape every week; saves about 20 minutes]');
      expect(file).toContain('3. Send it to the client [partial]');
      expect(file).toContain('4. Ask Lena to check it');
      expect(await page.getByRole('listitem').filter({ hasText: 'Ask Lena to check it' }).count()).toBe(1);
    } finally {
      await context.close();
    }
  });

  it('refreshes by itself when the window comes back: what the agent wrote while you were away is there', async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.getByText('Sarah Chen').first().waitFor();
      expect(await page.locator('main a[href*="process="]').count()).toBe(3);
      const files = await readFolder(page);
      await writeFolder(page, {
        'processes/team-sync/process.md': files['processes/weekly-client-report/process.md']!.replaceAll('weekly-client-report', 'team-sync').replace('title: Weekly client report', 'title: Team sync'),
        'processes/team-sync/corrections.md': '# Corrections: Team sync\n',
      });
      // the page was in the background and comes back (a refresh needs a few seconds since the last one)
      await page.waitForTimeout(3300);
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        window.dispatchEvent(new Event('focus'));
      });
      await page.getByRole('link', { name: /Team sync/ }).waitFor({ timeout: 15_000 });
      expect(await page.locator('main a[href*="process="]').count()).toBe(4);
    } finally {
      await context.close();
    }
  });

  it('edits a section with a diff, keeps the old version in history, and restores it (31)', { tags: ['critical'] }, async () => {
    const { context, page } = await fresh();
    try {
      await openFolder(page);
      await loadAgentBase(page);
      await page.locator('main a[href*="process=weekly-client-report"]').click();
      await page.getByRole('heading', { level: 1, name: 'Weekly client report' }).waitFor();
      await page.getByRole('button', { name: 'Edit Constraints' }).click();
      await page.getByRole('textbox', { name: 'Constraints' }).fill('Never name competitors.');
      await page.getByRole('button', { name: 'Review changes' }).click();
      expect(await page.getByText('Never name competitors.').count()).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Apply' }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const edited = await readFolder(page);
      expect(edited['processes/weekly-client-report/process.md']).toContain('Never name competitors.');
      const historyBefore = Object.keys(edited).filter((k) => k.startsWith('.memigo/history/') && k.includes('process.md'));
      expect(historyBefore.length).toBeGreaterThan(0);
      // the change log can undo it
      await page.getByRole('button', { name: 'Change history' }).click();
      await page.getByRole('button', { name: 'Undo the last change' }).click();
      await page.getByRole('heading', { name: 'Restore an earlier version' }).waitFor();
      await page.getByRole('button', { name: 'Restore', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.waitForFunction(() => !document.body.innerText.includes('Never name competitors.'));
      const restored = await readFolder(page);
      expect(restored['processes/weekly-client-report/process.md']).not.toContain('Never name competitors.');
    } finally {
      await context.close();
    }
  });
});
