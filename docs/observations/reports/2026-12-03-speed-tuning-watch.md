# v17 调速观察（早于躲避专项跟踪）

这是更早一次对公开页面的调速观察，当时页面版本为 **v17**，重点是试不同的坦克速度 / 弹速组合，**还没有进入后来以躲避表现为核心的跟踪**。截图在 `../live-watch-speed-tuning/`（共 21 张 PNG），拍摄于 2026-12-03 23:38–23:45 上海时间（UTC+8）。

页面上出现过的速度组合包括 120/250（当时控件默认）、120/180、140/250、140/200、160/200、100/180。这些局的时长、得分和观感都依赖当时的页面速度，**不能与后来默认物理为坦克 120、弹速 180、寿命 3.5 秒的 v28 / v29 官方系列直接比分**。v16 模拟系列用的是弹速 250、寿命 1.5 秒，与这里某些截图的 120/250 也不应随意等同（本页没有模拟日志可核对）。

下面只按文件名说明各张截图，不补充当时没有记下的胜负统计或走位结论。

## 控件与预载

- `00-controls-default-120-250.png`：控件默认 120/250。

![控件默认 120/250](../live-watch-speed-tuning/00-controls-default-120-250.png)

- `00-preload-game1-claude-win-14s.png`：预载第 1 局，Claude 胜，约 14 秒。

![预载第 1 局：Claude 胜，14 秒](../live-watch-speed-tuning/00-preload-game1-claude-win-14s.png)

## 120 / 250

- `01-120-250-game5-1v1-mid-15s.png`：第 5 局 1v1 中段，约 15 秒。
- `01-120-250-game5-1v1-mid-21s.png`：第 5 局 1v1 中段，约 21 秒。
- `01-120-250-game6-result-13.8s-claude.png`：第 6 局结果，Claude 胜，约 13.8 秒。
- `01-120-250-game8-mid-7s-crossfire.png`：第 8 局中段交叉火力，约 7 秒。
- `01-120-250-game8-result-13.4s-gemini.png`：第 8 局结果，Gemini 胜，约 13.4 秒。

![120/250 第 5 局约 15 秒](../live-watch-speed-tuning/01-120-250-game5-1v1-mid-15s.png)
![120/250 第 5 局约 21 秒](../live-watch-speed-tuning/01-120-250-game5-1v1-mid-21s.png)
![120/250 第 6 局：Claude 胜，13.8 秒](../live-watch-speed-tuning/01-120-250-game6-result-13.8s-claude.png)
![120/250 第 8 局约 7 秒交叉火力](../live-watch-speed-tuning/01-120-250-game8-mid-7s-crossfire.png)
![120/250 第 8 局：Gemini 胜，13.4 秒](../live-watch-speed-tuning/01-120-250-game8-result-13.4s-gemini.png)

## 120 / 180

- `02-120-180-game12-mid-7s-bullet-streams.png`：第 12 局中段弹流，约 7 秒。
- `02-120-180-game12-result-16.9s-gpt.png`：第 12 局结果，GPT 胜，约 16.9 秒。

![120/180 第 12 局约 7 秒弹流](../live-watch-speed-tuning/02-120-180-game12-mid-7s-bullet-streams.png)
![120/180 第 12 局：GPT 胜，16.9 秒](../live-watch-speed-tuning/02-120-180-game12-result-16.9s-gpt.png)

## 140 / 250

- `03-140-250-game16-mid-5s-close-quarters.png`：第 16 局中段近距离，约 5 秒。
- `03-140-250-game16-result-10.2s-gemini.png`：第 16 局结果，Gemini 胜，约 10.2 秒。

![140/250 第 16 局约 5 秒近距离](../live-watch-speed-tuning/03-140-250-game16-mid-5s-close-quarters.png)
![140/250 第 16 局：Gemini 胜，10.2 秒](../live-watch-speed-tuning/03-140-250-game16-result-10.2s-gemini.png)

## 140 / 200

- `04-140-200-game20-opening-2s.png`：第 20 局开局，约 2 秒。
- `04-140-200-game20-result-10.3s-deepseek.png`：第 20 局结果，DeepSeek 胜，约 10.3 秒。
- `04-140-200-game21-1v1-mid-12s.png`：第 21 局 1v1 中段，约 12 秒。
- `04-140-200-game21-result-15.1s-claude.png`：第 21 局结果，Claude 胜，约 15.1 秒。

![140/200 第 20 局开局约 2 秒](../live-watch-speed-tuning/04-140-200-game20-opening-2s.png)
![140/200 第 20 局：DeepSeek 胜，10.3 秒](../live-watch-speed-tuning/04-140-200-game20-result-10.3s-deepseek.png)
![140/200 第 21 局 1v1 约 12 秒](../live-watch-speed-tuning/04-140-200-game21-1v1-mid-12s.png)
![140/200 第 21 局：Claude 胜，15.1 秒](../live-watch-speed-tuning/04-140-200-game21-result-15.1s-claude.png)

## 160 / 200

- `05-160-200-game24-opening-0s.png`：第 24 局开局。
- `05-160-200-game24-mid-4s-close-graze.png`：第 24 局中段近距离擦弹，约 4 秒。
- `05-160-200-game24-result-13.0s-gemini.png`：第 24 局结果，Gemini 胜，约 13.0 秒。

![160/200 第 24 局开局](../live-watch-speed-tuning/05-160-200-game24-opening-0s.png)
![160/200 第 24 局约 4 秒近距离擦弹](../live-watch-speed-tuning/05-160-200-game24-mid-4s-close-graze.png)
![160/200 第 24 局：Gemini 胜，13.0 秒](../live-watch-speed-tuning/05-160-200-game24-result-13.0s-gemini.png)

## 100 / 180

- `06-100-180-game26-opening-0s.png`：第 26 局开局。
- `06-100-180-game26-mid-4s-two-skirmishes.png`：第 26 局中段两处交火，约 4 秒。
- `06-100-180-game26-result-13.3s-deepseek.png`：第 26 局结果，DeepSeek 胜，约 13.3 秒。

![100/180 第 26 局开局](../live-watch-speed-tuning/06-100-180-game26-opening-0s.png)
![100/180 第 26 局约 4 秒两处交火](../live-watch-speed-tuning/06-100-180-game26-mid-4s-two-skirmishes.png)
![100/180 第 26 局：DeepSeek 胜，13.3 秒](../live-watch-speed-tuning/06-100-180-game26-result-13.3s-deepseek.png)
