---
type: process
slug: weekly-client-report
title: Weekly client report
frequency: weekly
minutes_per_run: 40
automation: ready
inputs: [HubSpot export, Looker Studio dashboard, last week's notes]
output: document
runs: 7
corrections: 4
automation_percent: 92
skills: [weekly-client-report]
updated: 2026-10-09
---

# Weekly client report

## What we do

Every Friday I write a one-page report for each tier-one client. It says how the week went in numbers, what changed and why, what we recommend, and the one thing we need from the client.

## Steps

1. Pull last week's numbers from the Looker Studio dashboard, split by channel. [partial] [skill: numbers-checker]
2. Check them against the HubSpot export for leads and deals. [auto] [skill: numbers-checker]
3. Read my notes from the week for anything that explains a change. [manual]
4. Write the report in the usual shape: headline numbers, what changed, recommendation, one ask with a date. [auto]
5. Send it by noon as a short email with the document attached. [partial]

## What a good result looks like

The client can read it in two minutes. The numbers come first and each one names its channel. The explanation is plain and honest, including when a week was bad. It ends with exactly one ask and a date.

## Constraints

No exclamation marks. Never promise a result or a date the team has not confirmed. Never mention one client in another client's report. Healthcare clients (Brightside Dental) cannot receive any claim about treatment results.

## What it takes

Access to the Looker Studio dashboards and the HubSpot export, which I already have. A human check of the numbers before sending: a wrong figure in a client report costs trust. Low risk otherwise, because Lena reviews the first report to any new client.
