# v34 数据清单

快照冻结：2026-12-06 01:06:20 上海时间（UTC+8）。本清单覆盖**本追加包**将拷入 `docs/observations/` 的新增或更新文件；不含初版已入库的 v15–v29 大数据与截图。

## 版本

| 字段 | 值 |
| --- | --- |
| sha | `21f57e81ad9eff4feb231d6d3fa713c438fee8fd` |
| cacheBust | `js/main.js?v=34` |
| 官方系列 | 463–470（8） |
| 官方局数 | 400 |
| 玩法基线 | `5c7bafbe`（躲避重构）；本跑手 zip commit 为 `21f57e81` |

## 文件

| 文件 | 字节 | SHA-256 | 备注 |
| --- | ---: | --- | --- |
| `README.md` | 5098 | `3994f5f4d05ce0acc35b1810f3166d1e8876b012fe9fa7ec1fef6df1abd6dcaf` |  |
| `data/SOURCE-v34.txt` | 1323 | `dc872dfc286cab46b0dd276023ce0871f63508687cb35417b793663df371a3e0` |  |
| `data/series-v34.jsonl` | 11364 | `d07f91d48cc0b66f728b29f3731ec9a96bfe09b2a98f4326da4c196a12bcecbb` | 8 行 |
| `data/games-v34.jsonl.gz` | 83944 | `c734d5a9b8d4aee671b047087a465f3565fd954fbc77c7a26e95d59788e20cf2` | 400 行 |
| `data/behavior-summary-v34.json` | 28523 | `1ac0786f7d8c88a7259b5ba4a103c9fb32c055a0a14728889ba159cf7585c253` | BEHAVIOR 汇总 |
| `data/incomplete/series-462-note.md` | 979 | `09476288135c239baa0fdad42859f010c60add1cee7dfbf6ae1cdd38e2bbbf78` |  |
| `data/incomplete/series-462-games.jsonl.gz` | 2592 | `a1705df57da86bcd21c70f8d87539ff3a0b6b5aa7acaf2af2e415a76e3611495` | 9 行 |
| `data/incomplete/series-471-note.md` | 616 | `a1c3536cbdfb091c0ab94fd53ee447debda07edeba2adab0ac0374b7c425e413` |  |
| `data/incomplete/series-471-games.jsonl.gz` | 1824 | `b196768761e9b9dc96b9251c9c08c9e76b2842a12895cbfb0a8f8421425765c7` | 5 行 |
| `reports/2026-12-05-v34-cutover.md` | 1344 | `616431cbf2124637d43461070d720e0af92fe7d86c09fb5601674452a9b3761e` |  |
| `reports/2026-12-05-1200-v34-stage-report.md` | 3225 | `58ca2c14408b2b1274bc844dab4878f95e0dcfa1ededd7bd23178992eb2193bf` |  |
| `reports/2026-12-05-1600-v34-stage-report.md` | 2281 | `2bd4833db9c2b5b33140a411719bf02f0c9a87dd812266f9500270f7bc1686f5` |  |
| `reports/2026-12-05-2000-v34-stage-report.md` | 3131 | `9bb76a5579f55dcb803f5b3432ade9337f97512e33b1ae8f8c820f7585456f63` |  |
| `reports/2026-12-06-v34-snapshot-summary.md` | 5551 | `f56bccedfddb988fe7ddc51971c06ba77e4889924a1a4dc8d421ed4991ec6946` |  |
| `reports/2026-12-06-v34-dodge-observations.md` | 4023 | `1daf9187d59a9cbf697d271d00d4e3ca47dedca487aed671c517cfd5a5e198db` |  |

## 注意

- 官方游戏日志按 seriesId∈[463,470] 且 sha/cacheBust 同时匹配过滤。
- series 462（v29 切版残留）与 471（冻结时未完成的 v34）仅在 `incomplete/`。
- 未收录完整 `runner.log`；躲避统计见 `behavior-summary-v34.json`。
- 冻结后模拟可能继续写入 series 471+，那些行不属于本包。
- 初版 `data/MANIFEST.md` / `data/SOURCE.txt` 仍描述 v15–v29 快照；请**新增**本文件与 `SOURCE-v34.txt`，不要覆盖初版清单。

本清单文件自身：`data/MANIFEST-v34.md`（以仓库提交为准；避免自指哈希循环）。
