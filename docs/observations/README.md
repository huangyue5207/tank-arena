# TANK ARENA 观测快照

本目录存放模拟对局与线上人工观察的只读快照，位于仓库根目录的 `docs/observations/`。它**不是**游戏源码，也不包含正在运行的模拟进程。

## 快照时间线

| 快照 | 冻结时刻（上海时间 / UTC+8） | 内容 |
| --- | --- | --- |
| 初版入库（commit `d320818f`） | 2026-12-04 12:24:17 | v15 / v16 / v28 / **v29 至 series 440**；含 v28 线上观察与 v17 调速截图 |
| **本包追加（v34）** | **2026-12-06 01:06:20** | **v34 官方系列 463–470（400 局）**、分阶段汇报、躲避汇总、切版说明 |

说明：

- 初版快照之后，本机 v29 跑手还继续跑完了 series **441–461**，并在切版时留下 **462**（9 局 v29 残留）。这些结果仍主要留在本地模拟目录，**本次不入库**。
- v34 从 series **463** 起。完整样本与报告见下方「v34」入口。
- 仓库文档 `docs/2026-12-05-v34-dodge-rollout.md`（及其中 200 场前后对比）是另一份工作树 / `record-matches.js` 样本，**不是**本机长期跑手成绩，只能作对照。

## 版本对照

必须同时用 **sha 和 cacheBust** 区分版本，不要把不同版本的分数放进同一张官方表。

| 版本 | sha | cacheBust | 说明 |
| --- | --- | --- | --- |
| v15 | `90216e8452ddacb6ea63cc440b44ea9ad83af53f` | `js/main.js?v=15` | 早期模拟。初版快照有数据。 |
| v16 | `b9b96d06d506a8ec44ecb21ff08821ac0577e634` | `js/main.js?v=16` | 弹速 250、寿命 1.5 秒。物理与后续版本不同。 |
| v28 | `b62bdfe2f0f932a8f2de22904417cc2f6c4d2c72` | `js/main.js?v=28` | 坦克 120、弹速 180、半径 2、寿命 3.5 秒。 |
| v29 | `89b37742574728607fa3444eae3b9ff8f60c3dc3` | `js/main.js?v=29` | 物理同 v28。初版快照收录到 series 440；本机后来跑到 461（未入库）。 |
| **v34** | `21f57e81ad9eff4feb231d6d3fa713c438fee8fd` | `js/main.js?v=34` | 物理未改。躲避改为 arrive-only + 运动学推演等（玩法基线 `5c7bafbe`）。本包新增。 |

v34 来源说明见 `data/SOURCE-v34.txt`；初版各版本见 `data/SOURCE.txt`。

## 计分规则

- 自由混战（FFA），五车同场。
- 胜 1 分，平 0.5 分，负 0 分；**击杀不加分**。
- 设计预期顺序：Claude > Gemini > GPT > DeepSeek > 豆包。
- 平均名次对并列使用中间名次；系列第一按积分并列双方都计。

## 如何汇总官方样本

1. 只用本目录 `data/series-vXX.jsonl` 与 `data/games-vXX.jsonl.gz`。
2. 过滤时同时核对 `sha` 与 `cacheBust`。
3. 官方完整系列：`seriesLength` / `officialLength` 均为 50，已出现在对应 `series-*.jsonl`，且该 seriesId 在游戏日志里只有一个 sha / cacheBust。
4. 不要混用版本；尤其不要把 v16 与 v28/v29/v34、或把工作树 200 场样本与本机跑手混在一张表里。
5. v34 起可用 `BEHAVIOR` 汇总（`data/behavior-summary-v34.json`）看躲避段结局；仍不要把 `dodged` 百分比宣传成绝对闪避率。
6. 排除项：series 406 / 428 / 84 残留（见初版 `data/incomplete/`）；series **462**（v29 切版残留）；任何未写完系列（本包中的 **471**）。

## v34 入口（本包新增）

| 路径 | 内容 |
| --- | --- |
| `reports/2026-12-06-v34-snapshot-summary.md` | v34 累计总览（463–470，400 局） |
| `reports/2026-12-05-1200-v34-stage-report.md` | 12:00 口径：463–466（200 局） |
| `reports/2026-12-05-1600-v34-stage-report.md` | 16:00 口径：累计 463–468（300 局） |
| `reports/2026-12-05-2000-v34-stage-report.md` | 20:00 口径：累计 463–469（350 局） |
| `reports/2026-12-06-v34-dodge-observations.md` | 躲避 / 模式观察 |
| `reports/2026-12-05-v34-cutover.md` | 切版记录（v29→v34） |
| `data/series-v34.jsonl` / `data/games-v34.jsonl.gz` | 官方数据 |
| `data/behavior-summary-v34.json` | BEHAVIOR 汇总 |
| `data/SOURCE-v34.txt` / `data/MANIFEST-v34.md` | 来源与校验 |
| `data/incomplete/series-462-*` / `series-471-*` | 非官方片段 |

v34 官方合计（本快照）：**8 系列 / 400 局（463–470）**。累计积分 Claude 161 > Gemini 154.5 > GPT 75 > DeepSeek 10 > 豆包 0。

## 初版快照入口（仍保留）

| 路径 | 内容 |
| --- | --- |
| `reports/2026-12-04-1200-stage-report.md` | v29 时代 12:00 汇报（至 series 437） |
| `reports/2026-12-04-snapshot-summary.md` | v15–v29（至 440）重算 |
| `reports/2026-12-04-v28-live-watch.md` | v28 线上 10 局观察 |
| `reports/2026-12-03-speed-tuning-watch.md` | v17 调速观察 |
| `data/series-v15.jsonl` … `games-v29.jsonl.gz` | 初版分版本数据 |
| `live-watch-v28/` / `live-watch-speed-tuning/` | 截图 |

初版官方合计：v15 83×50；v16 322×50；v28 21×50（407–427）；v29 12×50（429–440）。

## 本目录没有收录什么

- `runner.log`、`runner.pid`（v34 只提供 BEHAVIOR 汇总 JSON）
- `series-NNNN.md`（与 series.jsonl 重复）
- `watch-raw.mp4`
- v29 的 series 441–461 原始对局（本次不入库）
- 把不同版本或工作树样本混在一起的「总榜」
