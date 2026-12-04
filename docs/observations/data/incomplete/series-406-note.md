# series 406：同一 seriesId 下混有 v16 与 v28（不计入官方 v28）

快照中的 `seriesId` 406 被复用了一次，**不能当作单一版本的官方完整系列**，也不计入本目录的官方 v28 合计（官方 v28 为 series 407–427）。

## 混用情况

| 片段 | sha | cacheBust | 局数 | gameIndex | 记录时间（原始日志标记为 HKT，与上海时间同一时刻，UTC+8） |
| --- | --- | --- | ---: | --- | --- |
| 未写完的 v16 残留 | `b9b96d06d506a8ec44ecb21ff08821ac0577e634` | `js/main.js?v=16` | 17 | 1–17 | 2026-12-04 01:29:48–01:29:52 |
| 随后完整的 v28 50 局 | `b62bdfe2f0f932a8f2de22904417cc2f6c4d2c72` | `js/main.js?v=28` | 50 | 1–50 | 2026-12-04 01:30:56–01:32:55 |

`series.jsonl` 里只有一行 series 406，对应的是后面那 50 局 v28（`seriesLength` / `officialLength` 均为 50），字段如下：

- 开始 / 结束：2026-12-04 01:30:53–01:32:55
- 平局 20，时限结束 19
- 积分：GPT 16.5，Claude 12，Gemini 8，豆包 7.5，DeepSeek 6.5
- `ranking`：gpt, claude, gemini, doubao, deepseek

即便这一行本身是完整的 50 局 v28 汇总，仍按约定**整组排除**：不写入 `series-v28.jsonl`，那 50 局也不写入 `games-v28.jsonl.gz`。前面 17 局 v16 残留同样不写入 `games-v16.jsonl.gz`（官方 v16 在 series 405 收束）。

这些原始对局仍保留在模拟目录的 `results/games.jsonl` 中，本快照未另存为独立数据文件，以免被误当作官方样本。

## 为何排除

官方完整系列要求：长度为 50、已写入 `series.jsonl`，并且**同一 seriesId 下只有一个 sha / cacheBust**。406 不满足最后一条。把 50 局 v28 单独加进官方表，会让“系列编号连续、可复现”的假设失效，也容易在按 seriesId 关联时把 v16 残留混进去。
