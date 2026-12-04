# TANK ARENA 观测快照

本目录是模拟对局与线上人工观察的只读快照，准备拷入仓库根目录的 `docs/observations/`。它**不是**游戏源码，也不包含正在运行的模拟进程。制作快照时没有改模拟器、没有删原始日志、也没有向 GitHub 推送。

- 快照时刻：**2026-12-04 12:24:17 上海时间（UTC+8）**
- 数据来源：`/workspace/tank-arena-sim/results/` 中当时的 `games.jsonl`、`series.jsonl`、`SOURCE.txt`（先整文件拷贝，再在副本上过滤）。原始日志时间戳标记为 HKT，与上海时间同一时刻（均为 UTC+8）。
- 当时模拟已切到 v29，最后一个完整系列是 series 440（结束于 12:24:15）。拷贝里没有进行中的未完成系列；模拟之后可能又继续写入，那些更新不在本快照中。
- 线上人工观察截图分别来自 `/workspace/tank-arena-watch-v28/` 与 `/workspace/tank-arena-watch-v17/`。

## 版本对照

必须同时用 **sha 和 cacheBust** 区分版本，不要把不同版本的分数放进同一张官方表。

| 版本 | sha | cacheBust | 说明 |
| --- | --- | --- | --- |
| v15 | `90216e8452ddacb6ea63cc440b44ea9ad83af53f` | `js/main.js?v=15` | 早期模拟。本快照日志未记录默认弹速 / 寿命。 |
| v16 | `b9b96d06d506a8ec44ecb21ff08821ac0577e634` | `js/main.js?v=16` | 弹速 250、寿命 1.5 秒。物理与 v28 / v29 不同，分数不可直接对比。 |
| v28 | `b62bdfe2f0f932a8f2de22904417cc2f6c4d2c72` | `js/main.js?v=28` | 默认物理：坦克速度 120、弹速 180、弹半径 2、寿命 3.5 秒。 |
| v29 | `89b37742574728607fa3444eae3b9ff8f60c3dc3` | `js/main.js?v=29` | 默认物理与 v28 相同。只改了 Claude：在 3.2 秒窗口内连续预判反弹，最多 8 次；另外四辆仍只预判第一面墙。快照时的当前版本。 |

更完整的来源说明见 `data/SOURCE.txt`。

## 计分规则

- 自由混战（FFA），五车同场。
- 胜 1 分，平 0.5 分，负 0 分。
- **击杀不加分。**
- 设计预期顺序：Claude > Gemini > GPT > DeepSeek > 豆包。观测顺序若不同，应在报告里明确写出来。
- 平均名次对并列使用中间名次（平局存活者同列第一，同时死亡共享名次）。
- 系列第一：同一系列里积分最高者都计一次第一（并列双方都算第一）。

## 如何汇总官方样本

1. 只用本目录 `data/series-vXX.jsonl` 与 `data/games-vXX.jsonl.gz`，不要直接按 `seriesId` 去切原始总日志。
2. 过滤时同时核对 `sha` 与 `cacheBust`，与上表一致才算该版本。
3. 官方完整系列要求：`seriesLength` / `officialLength` 均为 50，已出现在 `series.jsonl`，并且该 seriesId 在游戏日志里只有一个 sha / cacheBust。
4. 不要混用版本，也不要把 v16（或 v15）的分数和 v28 / v29 放在同一张对比表里。
5. 时限局：`duration` 恰好为 180 秒，与各系列 `timeCaps` 合计一致。平局不全是时限局（也有最后两人几乎同时倒下）。
6. 「被反弹弹打死的对局占比」建议用该车被 `killLog.bounces > 0` 的子弹击杀的局数 / 总局数（每车每局至多死一次）。若要看「死于反弹的条件概率」，改用死亡次数做分母，并在文中标明。
7. 自伤：日志没有独立字段，需从 `killLog` 统计 `killerId == victimId`。
8. 日志没有逐弹躲避成功 / 失败字段，不要编造躲弹成功率。可用的只是早死、反弹死亡、均速、一发未开、第一枪时间等间接指标。
9. 必须排除：
   - series 406：同一编号混有 v16 与 v28，整组不入官方 v28（见 `data/incomplete/series-406-note.md`）
   - series 428：不完整的 v28 片段，仅 33 局，未写入 `series.jsonl`（见 `data/incomplete/series-428-games.jsonl.gz`）
   - series 84 下残留的 21 局 v15：官方 v16 只收该编号的 50 局 v16（见 `data/incomplete/series-84-note.md`）
   - 任何尚未写入 `series.jsonl` 的进行中系列（本快照中没有）

本快照的官方合计：v15 为 83 系列 / 4150 局（1–83）；v16 为 322 系列 / 16100 局（84–405）；v28 为 21 系列 / 1050 局（407–427）；v29 为 12 系列 / 600 局（429–440）。重算见 `reports/2026-12-04-snapshot-summary.md`。

## 本目录没有收录什么

为避免重复和误把运行时文件提交进仓库，本快照**没有**收录：

- `runner.log`、`runner.pid`（模拟运行时文件）
- 模拟结果目录里按系列写出的 `series-NNNN.md`（与 `series.jsonl` 重复，快照时约 438 个）
- 线上观察的 `watch-raw.mp4`
- series 406 的原始对局、series 84 的 21 局 v15 残留（只在说明里记录；原始数据仍在模拟目录的 `games.jsonl`）

## 文件导航

| 路径 | 内容 |
| --- | --- |
| `reports/2026-12-04-1200-stage-report.md` | 12:00 上海时间提交的阶段汇报原文（当时 v29 统计到 series 437） |
| `reports/2026-12-04-snapshot-summary.md` | 按本快照重算的官方合计，已计入 12:00 之后写完的 series 438–440 |
| `reports/2026-12-04-v28-live-watch.md` | v28 线上页面 10 局公开 FFA 的文字记录与截图说明 |
| `reports/2026-12-03-speed-tuning-watch.md` | 更早的 v17 调速观察（分数不可与 v28 / v29 相比） |
| `data/` | 分版本的 `series-*.jsonl` 与 `games-*.jsonl.gz`、`SOURCE.txt`、`MANIFEST.md` |
| `data/incomplete/` | 非官方样本的说明与 series 428 片段 |
| `live-watch-v28/` | v28 线上观察截图（不含视频） |
| `live-watch-speed-tuning/` | v17 调速观察截图 |

把本目录拷进仓库的步骤见快照包外的 `PACKAGING.md`。
