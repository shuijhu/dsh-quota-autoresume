---
name: quota-autoresume
description: "Resumes Codex tasks that stopped because the plan quota ran out (HTTP 429, rate limit, quota exhausted, 余额不足 / 额度不足). Use when a task died from an exhausted quota and should be picked up again at the next quota reset, or when the user asks which tasks are waiting for a quota reset, to resume them now, or to check the auto-resume daemon."
---

# Quota Auto-Resume

The plugin watches the Codex rollout files for turns that failed because the
plan quota ran out. Those threads are **parked** instead of lost, and a short
"continue" message is handed back to them at the next quota reset boundary
(00:00, 05:00, 10:00, 15:00 and 20:00 local time by default; the windows are
customisable to the minute as `HH:MM`).

## Tools

The plugin registers one MCP server named `quota_autoresume` with five tools:

| Tool | Purpose |
| --- | --- |
| `quota_autoresume_status` | Parked tasks, next reset time, daemon state. |
| `quota_autoresume_resume_now` | Resume every parked task (or one `thread_id`) right away. |
| `quota_autoresume_set_slots` | Change the reset windows (`reset_slots`, e.g. `["00:00","06:30"]`). |
| `quota_autoresume_forget` | Drop a parked task so it is never resumed. |
| `quota_autoresume_park` | Park a thread by hand so it is resumed at the next reset. |

Call `quota_autoresume_status` first when the user asks about quota, a dead
task, or "what is still waiting". Use `quota_autoresume_resume_now` when the
user explicitly asks to continue now instead of waiting for the reset. Use
`quota_autoresume_set_slots` when the user asks for a different reset time.

## Command line

The same actions are available from a terminal, using the plugin folder as the
working directory:

```bash
node scripts/quota-autoresume.mjs status
node scripts/quota-autoresume.mjs resume-now
node scripts/quota-autoresume.mjs set-slots 00:00 06:30
node scripts/quota-autoresume.mjs forget <thread-id>
node scripts/quota-autoresume.mjs park <thread-id>
```

## Configuration

Runtime files live in `$CODEX_HOME/quota-autoresume` (`state.json`,
`config.json`, `quota-autoresume.log`, `daemon.lock`). Override the defaults
in `config.json`:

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
| `enabled` | `true` | Master switch of the daemon. |
| `resetSlots` | `["00:00","05:00","10:00","15:00","20:00"]` | Local wall-clock reset windows as `HH:MM`, minute precision; `00:00` is midnight. |
| `resetHours` | `[5,10,15,20,24]` | Legacy whole-hour boundaries, used only when `resetSlots` is empty; `24` means midnight. |
| `resumeMessage` | Chinese continue prompt | Message handed to the parked task. |
| `detectAllErrors` | `false` | Park on any turn error, not only quota-shaped ones. |
| `maxAttempts` | `0` | Resume attempts per parked task; `0` means unlimited. |
| `pollIntervalSec` | `15` | How often the daemon scans for new quota failures. |
| `quotaPatterns` | built-in list | Extra regular expressions that mark a failure as a quota failure. |

## Notes

- The daemon is started automatically by the MCP server and keeps running
  across Codex restarts, so a task parked while Codex was closed is resumed
  as soon as the daemon starts again.
- A parked task is resumed with `codex queue --thread <id> --message "<msg>" --resume`;
  if that fails the plugin falls back to `codex exec resume --skip-git-repo-check`.
- Everything the plugin does is appended to `$CODEX_HOME/quota-autoresume/quota-autoresume.log`.