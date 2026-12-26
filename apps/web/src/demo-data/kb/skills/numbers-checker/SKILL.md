---
name: numbers-checker
description: "Pulls last week's numbers for a client, split by channel, and checks them against the HubSpot export. Use when starting the weekly client report or when a number looks wrong."
source: created
capabilities: [read]
process: weekly-client-report
steps: [1, 2]
updated: 2026-09-24
---

# Numbers checker

Ask for the client and the week. Take the numbers from the Looker Studio dashboard, split by channel, then check leads and deals against the HubSpot export.

Report what matches and what does not, one line each, with both figures. Never round a figure and never fill a gap with a guess: say it is missing.
