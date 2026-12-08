# 套餐额度自动续跑 (Quota Auto-Resume)

[English](README.md) | **简体中文**

一个 DeepSeek Harness 插件：任务因套餐额度耗尽而中断后，插件会把它挂起，等额度重置后自动接着跑。

> 这个仓库包含同一思路的**两套实现**：
>
> - 仓库根目录的 **DeepSeek Harness (DSH)** 插件——见下文；
> - [`codex/`](codex/README.md) 下的 **Codex** 插件，通过 [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json) 里的本地市场安装并在全局启用。

## 它解决什么问题

跑长任务时，模型请求一旦把套餐额度用光，这一轮就会以错误结束，任务停在办到一半的地方。等你回来重新续上的时候，往往已经忘了上下文，还得手动再催一遍。

这个插件把这段等待自动化了：额度用尽 → 挂起 → 等到重置时间点 → 自动发一条"继续"提示词 → 任务从中断处接着做。

## 工作流程

1. 模型请求耗尽额度时，该轮以错误结束。插件识别这类失败（HTTP 429、`rate_limit`、`quota`、`insufficient`、`balance`、`余额不足`、`额度`、`限额`、`限流`、`超出…限制` 等），把该会话**挂起**，而不是任它丢失。
2. 为下一个额度重置时间点设定定时器，默认为本地时间的 **00:00、05:00、10:00、15:00 和 20:00**。时段**可以精确到分钟**（`HH:MM`），且支持运行时修改。
3. 到点后，向每个挂起的会话投递一条简短的"继续"提示词，让智能体从停下的地方接着做。

挂起列表保存在插件目录下的 `state.json`，因此重启 Harness 不会丢失中断的任务。如果任务挂起期间 Harness 被关闭，而重新启动时已经错过了某个重置时间点，该任务会被**立即续跑**。所有动作都会追加写入 `plugin.log`。

## 配置

### 在图形界面里改（推荐）

打开 **设置 → 插件**，找到 **套餐额度自动续跑** 这一行，点开它的配置页。可以修改重置时段、续跑提示词、额度匹配规则、最大续跑次数以及两个开关。

所有字段都是易变的（volatile），改完**无需重启** Harness，也无需重载插件。修改会先暂存，点 **保存** 后立即生效，并按新的时段重新设定定时器；点 **放弃修改** 则丢弃暂存的改动。

### 通过配置文件改

行配置位于本包的 `cordis.patch.yml`。要针对自己的 profile 覆盖，在 profile 的补丁层（`~/.dsh/profiles/<profile>/cordis.patch.yml`）追加：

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

### 配置项

| 选项 | 默认值 | 含义 |
| --- | --- | --- |
| `enabled` | `true` | 总开关。 |
| `resetSlots` | `['00:00','05:00','10:00','15:00','20:00']` | 本地墙钟时间（精确到分钟）的重置时段，格式 `HH:MM`。`00:00` 表示午夜。 |
| `resetHours` | `[5,10,15,20,24]` | 旧版的整点时段，**仅在 `resetSlots` 为空时**使用。`24` 表示午夜。图形界面不显示该项，请改用 `resetSlots`。 |
| `resumeMessage` | 中文续跑提示词 | 投递给挂起任务的消息。 |
| `detectAllErrors` | `false` | 为 `true` 时，任何轮次错误都会挂起，而不只是额度类错误。 |
| `maxAttempts` | `0` | 每个挂起任务的最大续跑次数；`0` 表示不限次数。 |
| `quotaPatterns` | 内置列表 | 额外的正则表达式，用于把某次失败判定为额度失败。 |

## 使用方式

- **斜杠命令** `/quota-resume` —— 显示挂起任务和下次重置时间；`/quota-resume now` 立即续跑所有挂起任务。
- **工具** `quota_autoresume` —— `action: "status" | "resume_now" | "forget"`。传入 `resetSlots: ["00:00", "06:30"]` 会把新的时段写入插件行配置并立即生效。

> 该工具是全局注册的，如果某个智能体预设限制了工具集，它会被隐藏；斜杠命令则始终可用。

## 安装

### 本地开发安装（`link:`）

当插件以 pnpm 的 `link:` 协议安装时（即在 profile 的 `node_modules` 里放一个指向本目录的符号链接），Node 会从 `index.js` 的**真实路径**解析裸导入，而不是从 profile 解析。`index.js` 导入了 `@deepseek-ai/schemastery`，因此如果没有额外处理，入口会以如下错误激活失败：

```
failed to import: Error [ERR_MODULE_NOT_FOUND]: Cannot find package
'@deepseek-ai/schemastery' imported from ...\dsh-quota-autoresume\index.js
```

因此本目录带有一个 `node_modules\@deepseek-ai` junction，指向 profile 里提升后的 `@deepseek-ai` 作用域——其他已安装的包也是从这里解析这些库的。在新机器上 clone 仓库后需要重新创建它：

```powershell
New-Item -ItemType Junction `
  -Path .\node_modules\@deepseek-ai `
  -Target "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\@deepseek-ai"
```

以普通方式（非 `link:`）安装时，包会被复制进 profile，无需 junction。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `index.js` | 插件入口：错误识别、挂起、重置定时器、续跑。 |
| `client.js` | 浏览器端：插件设置页里的该行配置界面。 |
| `schedule.js` | 纯函数：重置边界计算与额度失败识别。 |
| `test/schedule.test.mjs` | 上述两者的测试——运行 `node test/schedule.test.mjs`。 |
| `test/host.test.mjs` | 宿主端注册路径的测试（用模拟 Cordis 上下文）。 |
| `test/client.test.cjs` | 浏览器端逻辑的测试。 |
| `state.json` / `plugin.log` | 运行时状态与日志（已被 git 忽略）。 |

## Codex 插件

```bash
codex plugin marketplace add <本仓库路径>
codex plugin add quota-autoresume@local-quota
```

该插件监视 Codex 的 rollout 文件，找出因额度耗尽而中断的轮次，把这些线程挂起，并在下一个重置时间点（默认本地时间 05:00、10:00、15:00、20:00 和 24:00）投递一条简短的"继续"消息。它提供 `quota_autoresume` MCP 服务，包含 `status`、`resume_now`、`forget`、`park`、`set_slots` 等工具，并保持一个后台守护进程，使 Codex 重启后仍能续跑。

详见 [`codex/README.md`](codex/README.md)。

## 测试

```bash
node test/schedule.test.mjs
node test/host.test.mjs
node test/client.test.cjs
node test/profile-loader.mjs
```

## 许可证

MIT，见 [LICENSE](LICENSE)。
