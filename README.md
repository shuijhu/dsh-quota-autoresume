# Quota Auto-Resume (套餐额度自动续跑)

**English** | [简体中文](README.zh-CN.md)

A DeepSeek Harness plugin that keeps a task alive across a plan-quota reset.

> This repository ships **two** ports of the same idea:
>
> - the **DeepSeek Harness (DSH)** plugin in the repository root — see below;
> - the **Codex** plugin in [`codex/`](codex/README.md), installed into Codex
>   and enabled globally through the local marketplace in
>   [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json).

## Codex plugin

```bash
codex plugin marketplace add <path to this repository>
codex plugin add quota-autoresume@local-quota
```

The plugin watches the Codex rollout files for turns that died because the
plan quota ran out, parks those threads, and hands a short "continue" message
back to them at the next quota reset boundary (05:00, 10:00, 15:00, 20:00 and
24:00 local time by default). It exposes the `quota_autoresume` MCP server with
`status`, `resume_now`, `forget` and `park`, and it keeps a background daemon
alive across Codex restarts.

See [`codex/README.md`](codex/README.md) for the details.

## DeepSeek Harness plugin

## What it does

1. A model request that exhausts the plan quota ends the turn with an error.
   The plugin recognises that failure (HTTP 429, `rate_limit`, `quota`,
   `insufficient`, `余额不足`, `额度`, …) and **parks** the Session instead of
   losing it.
2. It arms a timer for the next quota reset boundary — by default
   **00:00, 05:00, 10:00, 15:00 and 20:00** local time. The windows are
   **customisable to the minute** (`HH:MM`) and can be changed at runtime.
3. At that boundary it admits a short "continue" prompt into every parked
   Session, so the agent picks the work up again from where it stopped.

The parked list is written to `state.json` next to the plugin, so a restart of
the Harness does not lose a stopped task. If the Harness was closed while a
task was parked and it starts again after a reset boundary already passed, the
task is resumed immediately. Every action is appended to `plugin.log`.

## Configuration

### In the GUI (recommended)

Open **Settings → Plugins**, find the **Quota auto-resume** row and use its
configure control to open the row's configuration page. The page edits the reset
slots, the resume prompt, the quota patterns, the maximum number of resume
attempts and the two switches.

Every field is volatile, so a change takes effect without a restart of the
Harness and without a restart of the plugin. The edits are staged until you
press **Save**; the timer is re-armed against the new slots as soon as the save
is accepted. **Discard** drops the staged edits.

### Local development install (`link:`)

When the bundle is installed with pnpm's `link:` protocol — a symlink in the
profile's `node_modules` pointing at this directory — Node resolves bare imports
from the **real** path of `index.js`, not from the profile. `index.js` imports
`@deepseek-ai/schemastery`, so without help the entry fails to activate with:

```
failed to import: Error [ERR_MODULE_NOT_FOUND]: Cannot find package
'@deepseek-ai/schemastery' imported from ...\dsh-quota-autoresume\index.js
```

This directory therefore carries a `node_modules\@deepseek-ai` junction that
points at the profile's hoisted `@deepseek-ai` scope, which is where every other
installed package resolves those libraries. Recreate it after cloning the
repository on another machine:

```powershell
New-Item -ItemType Junction `
  -Path .\node_modules\@deepseek-ai `
  -Target "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\@deepseek-ai"
```

A regular (non-`link:`) install copies the package into the profile and needs no
junction.

### In the profile patch layer

The row config lives in `cordis.patch.yml` of this package. To change it for
your profile, add an override to the profile patch layer
(`~/.dsh/profiles/<profile>/cordis.patch.yml`):

```yaml
- id: quota-autoresume
  name: '@local/dsh-quota-autoresume'
  config:
    enabled: true
    resetSlots: ['00:00', '05:00', '10:00', '15:00', '20:00']
    resetHours: [5, 10, 15, 20, 24]
    resumeMessage: '套餐额度已重置，请继续之前中断的任务。'
    detectAllErrors: false
    maxAttempts: 0
```

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master switch. |
| `resetSlots` | `['00:00','05:00','10:00','15:00','20:00']` | Local wall-clock reset windows as `HH:MM`, minute precision. `00:00` is midnight. |
| `resetHours` | `[5,10,15,20,24]` | Legacy whole-hour boundaries, used only when `resetSlots` is empty. `24` means midnight. It is not shown in the GUI page; use `resetSlots` there. |
| `resumeMessage` | Chinese continue prompt | Message handed to the parked task. |
| `detectAllErrors` | `false` | Park on any turn error, not only quota-shaped ones. |
| `maxAttempts` | `0` | Resume attempts per parked task; `0` means unlimited. |
| `quotaPatterns` | built-in list | Extra regular expressions that mark a failure as a quota failure. |

## Controls

- **Slash command** `/quota-resume` — prints the parked tasks and the next
  reset time; `/quota-resume now` resumes every parked task immediately.
- **Tool** `quota_autoresume` — `action: "status" | "resume_now" | "forget"`.
  Passing `resetSlots: ["00:00", "06:30"]` writes a new reset-slot list into
  the plugin row configuration and applies it immediately.
  The tool is registered globally, so an agent preset that restricts the tool
  set hides it; the slash command always works.

## Files

| File | Purpose |
| --- | --- |
| `index.js` | Plugin entry: detection, parking, reset timer, resume. |
| `client.js` | Browser half: the plugin row page in the Plugins settings. |
| `schedule.js` | Pure reset-boundary arithmetic and quota-failure detection. |
| `test/schedule.test.mjs` | Checks for both — run `node test/schedule.test.mjs`. |
| `state.json` / `plugin.log` | Runtime state and log (git-ignored). |
