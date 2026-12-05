# series 462：切到 v34 时留下的 v29 未完成片段

- sha：`89b37742574728607fa3444eae3b9ff8f60c3dc3`
- cacheBust：`js/main.js?v=29`
- 局数：9（gameIndex 1–9）
- 记录时间：2026-12-05 10:20:48–10:21:02（原始日志标记为 HKT，与上海时间同一时刻，UTC+8）
- **未写入** `series.jsonl`
- **不是** v34，也不计入任何官方完整系列

2026-12-05 10:21 左右把模拟从 v29 切到 v34 时，旧跑手被停掉，series 462 只写了 9 局。数据按 append-only 留在 `games.jsonl` 里。新跑手从 series **463** 起跑 v34（`1 + max(series.jsonl, games.jsonl)`，因此不会复用 462）。

本目录提供 `series-462-games.jsonl.gz` 仅作切版证据；官方 v34 表从 463 开始。v29 在切版前最后一个完整系列是 **461**。仓库里上一份观测快照（commit `d320818f`）只收录到 v29 的 series 440；441–461 及本片段仍主要留在本地模拟目录，本次也不把 441–461 入库。
