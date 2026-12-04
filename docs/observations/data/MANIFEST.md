# 数据清单

快照时刻：2026-12-04 12:24:17 上海时间（UTC+8）。下列大小与 SHA-256 均针对本目录已写入的文件。`series-*.jsonl` 与 `games-*.jsonl.gz` 保留了原始日志行（只做分版本过滤，没有重序列化）。

## 版本映射（sha 与 cacheBust 必须同时匹配）

| 版本 | sha | cacheBust | 官方系列 | 官方局数 |
| --- | --- | --- | --- | ---: |
| v15 | `90216e8452ddacb6ea63cc440b44ea9ad83af53f` | `js/main.js?v=15` | 1–83（83） | 4150 |
| v16 | `b9b96d06d506a8ec44ecb21ff08821ac0577e634` | `js/main.js?v=16` | 84–405（322） | 16100 |
| v28 | `b62bdfe2f0f932a8f2de22904417cc2f6c4d2c72` | `js/main.js?v=28` | 407–427（21） | 1050 |
| v29 | `89b37742574728607fa3444eae3b9ff8f60c3dc3` | `js/main.js?v=29` | 429–440（12） | 600 |

完整来源说明见同目录 `SOURCE.txt`（15 行，1087 字节，SHA-256 `524ef7dff46bc37e55f86bdffb9918513f4eff9ba3b429e71bf624dd3e0316cb`）。

## 官方数据文件

| 文件 | 行数 | 体积（字节） | 未压缩（字节） | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| `series-v15.jsonl` | 83 | 116846 | — | `5831bf11b57fd8fbbd1644a00fd43987fc26e20627f66c0cad5f249cc7530e7a` |
| `series-v16.jsonl` | 322 | 453524 | — | `ee96cd267d1fa713c157c3a9ae10e6c59b9e3bd7a592758a866d0aba227773d0` |
| `series-v28.jsonl` | 21 | 29752 | — | `9b48a525feaab48290ae52aed0f18b282768aa47419d65f3a6c303af40ff5c2f` |
| `series-v29.jsonl` | 12 | 16992 | — | `69ac48250a7a6874831aa84e29eedd2dd1895feb07d2529ca9d713bdc2ee3c34` |
| `games-v15.jsonl.gz` | 4150 | 776265 | 8530898 | `11a0cb5d80ce155173c84af605268d2f1d5a4845b3c81265fdc1223e86edbd88` |
| `games-v16.jsonl.gz` | 16100 | 3063546 | 33167029 | `e1b702f2d712d17a5aeb32763a6427ed1f79190e1d18142a5063b212596ce63c` |
| `games-v28.jsonl.gz` | 1050 | 207636 | 2148256 | `a153d261707c1bab865f13d9e2e86dafeeed52f9d4cdab156cd06e6045551cf3` |
| `games-v29.jsonl.gz` | 600 | 119477 | 1228958 | `ce6fbdd38199363e4e140b3133bc4b9d980cd05a89e369ef2a529b6ccaee733e` |

官方系列合计 438 行（83+322+21+12），官方对局合计 21900 行（4150+16100+1050+600）。原始快照副本里还有 439 行 `series.jsonl`（多出的一行是被排除的 series 406）和 22021 行 `games.jsonl`（多出 121 局非官方对局，见下）。

## 非官方 / 不完整

| 文件 | 行数 | 体积（字节） | 未压缩（字节） | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| `incomplete/series-428-games.jsonl.gz` | 33 | 7518 | 67849 | `066696f9faea5f56fb0c7bc5167e2b3a182bb4ea6283510f8714636434731e18` |
| `incomplete/series-406-note.md` | — | 1837 | — | `1b5037685e77d7ab95313fa736320de4090fca9641bdd08089254e72ea08011d` |
| `incomplete/series-84-note.md` | — | 1822 | — | `73d2815cecf71d153866a3bb042bfb96440d7a06b8e3435aaf4eaba3ce805611` |

原始 `games.jsonl` 里未写入上述官方 gzip、也未另存为独立数据文件的片段：

- series 84：21 局 v15 残留（gameIndex 1–21，2026-12-03 17:44:57–17:45:00）
- series 406：17 局 v16 残留（1–17，2026-12-04 01:29:48–01:29:52）加上 50 局完整 v28（有 `series.jsonl` 行，但按约定整组排除）

这 21+17+50=88 局，再加上 33 局 series 428，正好是 22021-21900=121 局。快照拷贝里没有进行中的未完成系列。

## 注意事项

- 过滤官方游戏日志时按 **seriesId 属于该版本官方编号，且 sha / cacheBust 同时匹配**。不能只按 seriesId 切片：series 84 和 406 会把两个版本混在一起。
- series 406 整组不入 `series-v28.jsonl` / `games-v28.jsonl.gz`。
- series 84 的 `series.jsonl` 行和 50 局 v16 进入官方 v16；21 局 v15 残留两边都不进。
- 本快照没有收录 `runner.log`、`runner.pid`，也没有收录与 `series.jsonl` 重复的 `series-NNNN.md`。
- 模拟在快照之后可能继续追加日志；那些新行不属于本包。
- gzip 使用 Python `gzip` 压缩等级 9。行数可用 `gzip -dc file.jsonl.gz | wc -l` 核对。

## 截图（不含视频）

- `live-watch-v28/`：23 张 PNG，共 1,360,214 字节。没有第 1 局截图，没有 `watch-raw.mp4`。
- `live-watch-speed-tuning/`：21 张 PNG，共 1,429,433 字节。

文件名清单见对应报告。文字说明在 `reports/2026-12-04-v28-live-watch.md` 与 `reports/2026-12-03-speed-tuning-watch.md`。
