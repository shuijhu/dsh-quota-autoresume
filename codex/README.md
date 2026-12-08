# Quota Auto-Resume — Codex plugin

A Codex plugin that keeps a task alive across a plan-quota reset.

## What it does

1. A model request that exhausts the plan quota ends the turn with an error.
   The plugin recognises that failure (HTTP 429, `rate_limit`, `quota`,
   `insufficient`, `余额不足`, `额度不足`, `限流`, …) and **parks** the thread
   instead of losing it.
2. It arms a timer for the next quota reset boundary — by default
   **00:00, 05:00, 10:00, 15:00 and 20:00** local time. The windows are
   **customisable to the minute** (`HH:MM`).
3. At that boundary it admits a short "continue" prompt into every parked
   thread, so the agent picks the work up again from where it stopped.

The parked list is written to `$CODEX_HOME/quota-autoresume/state.json`, so a
restart of Codex does not lose a stopped task. If Codex was closed while a
task was parked and the daemon starts again after a reset boundary already
passed, the task is resumed immediately. Every action is appended to
`$CODEX_HOME/quota-autoresume/quota-autoresume.log`.

## How the detection works

Codex writes one JSONL *rollout* file per session under
`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl`. A quota failure shows up
there as an `event_msg` whose payload carries an `error` object:

```json
{"type":"event_msg","payload":{"type":"task_complete","error":{"message":"429 … 额度不足"}}}
```

The background daemon tails those files (byte offsets are remembered in
`scan.json`), so it only ever looks at the new bytes. The thread id and the
working directory come from the `session_meta` line at the top of the file.

## How the resume works

A parked thread is resumed with

```
codex queue --thread <id> --message "<continue message>" --resume
```

which delivers the message into the running thread, or resumes the closed
thread on the local daemon. If that command fails, the plugin falls back to a
headless

```
codex exec resume --skip-git-repo-check <id> "<continue message>"
```

## Installation

The plugin lives in this folder and is published through the local
marketplace in the repository root.

```bash
codex plugin marketplace add <path to this repository>
codex plugin add quota-autoresume@local-quota
```

The second command installs the plugin and writes

```toml
[plugins."quota-autoresume@local-quota"]
enabled = true
```

to `~/.codex/config.toml`, which enables it globally. `codex plugin list`
shows it as `installed, enabled`.

Re-run `codex plugin add quota-autoresume@local-quota` after changing the
source to refresh the installed copy in
`~/.codex/plugins/cache/local-quota/quota-autoresume/`.

## Controls

**MCP tools** (server `quota_autoresume`):

| Tool | Purpose |
| --- | --- |
| `quota_autoresume_status` | Parked tasks, next reset time, daemon state. |
| `quota_autoresume_resume_now` | Resume every parked task (or one `thread_id`) right away. |
| `quota_autoresume_set_slots` | Change the reset windows (`reset_slots`, e.g. `["00:00","06:30"]`). |
| `quota_autoresume_forget` | Drop a parked task so it is never resumed. |
| `quota_autoresume_park` | Park a thread by hand so it is resumed at the next reset. |

**Command line** (from the installed plugin folder):

```bash
node scripts/quota-autoresume.mjs status
node scripts/quota-autoresume.mjs resume-now [thread-id]
node scripts/quota-autoresume.mjs set-slots 00:00 06:30 12:00
node scripts/quota-autoresume.mjs forget <thread-id>
node scripts/quota-autoresume.mjs park <thread-id> [reason]
node scripts/quota-autoresume.mjs daemon
```

## Configuration

The runtime files live in `$CODEX_HOME/quota-autoresume`:

| File | Purpose |
| --- | --- |
| `state.json` | The parked tasks. |
| `scan.json` | Byte offsets of the rollout files that were already inspected. |
| `config.json` | Your overrides of the defaults (optional). |
| `quota-autoresume.log` | Append-only log of everything the plugin did. |
| `daemon.lock` | The pid of the running daemon. |

`config.json` accepts:

```json
{
  "enabled": true,
  "resetSlots": ["00:00", "05:00", "10:00", "15:00", "20:00"],
  "resetHours": [5, 10, 15, 20, 24],
  "resumeMessage": "套餐额度已重置。请继续之前因额度耗尽而中断的任务。",
  "detectAllErrors": false,
  "maxAttempts": 0,
  "pollIntervalSec": 15,
  "quotaPatterns": []
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master switch; the daemon exits when it is `false`. |
| `resetSlots` | `["00:00","05:00","10:00","15:00","20:00"]` | Local wall-clock reset windows as `HH:MM`, minute precision. `00:00` is midnight. |
| `resetHours` | `[5,10,15,20,24]` | Legacy whole-hour boundaries, used only when `resetSlots` is empty. `24` means midnight. |
| `resumeMessage` | Chinese continue prompt | Message handed to the parked task. |
| `detectAllErrors` | `false` | Park on any turn error, not only quota-shaped ones. |
| `maxAttempts` | `0` | Resume attempts per parked task; `0` means unlimited. |
| `pollIntervalSec` | `15` | How often the daemon scans for new quota failures. |
| `quotaPatterns` | built-in list | Extra regular expressions that mark a failure as a quota failure. |

The configuration is re-read on every poll cycle, so a change takes effect
without restarting Codex.

## Files

| File | Purpose |
| --- | --- |
| `.codex-plugin/plugin.json` | Plugin manifest. |
| `.mcp.json` | The MCP server definition. |
| `skills/quota-autoresume/SKILL.md` | The skill the agent reads. |
| `scripts/lib.mjs` | Paths, configuration, state and log helpers. |
| `scripts/schedule.mjs` | Pure reset-boundary arithmetic and quota detection. |
| `scripts/resume.mjs` | The resume mechanisms and the parked-task report. |
| `scripts/daemon.mjs` | The background daemon. |
| `scripts/mcp-server.mjs` | The MCP server. |
| `scripts/quota-autoresume.mjs` | The command line helper. |
| `test/schedule.test.mjs` | Checks — run `node test/schedule.test.mjs`. |