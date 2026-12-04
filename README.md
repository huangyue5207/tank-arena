# TANK ARENA

单页静态复刻：俯视 2D 坦克迷宫自由混战。五辆坦克（`gpt`、`claude`、`deepseek`、`doubao`、`gemini`）的移动、躲避、瞄准和开火全部由仓库内的**固定脚本**驱动，对局过程中不会调用任何大模型 API。

这些脚本是受公开视频对局启发的**示例实现**，占用与「不同 AI 写成的脚本」相同的插槽和 `createScript` API，但不是原视频脚本，也不是直播推理。

## 打开页面

需要一个静态服务器（浏览器不能直接用 `file://` 加载 ES modules）：

```bash
# 在仓库根目录执行
python3 -m http.server 8080
```

或：`npm start`

然后在浏览器打开 http://localhost:8080/ 。

## 在线体验

在浏览器打开 https://huangyue5207.github.io/tank-arena/ 即可游玩。

页面控制：暂停/继续、倍速 1x/2x/4x、重开 50 局系列、跳过本局，以及坦克速度、子弹速度。规则为自由混战、一击淘汰、子弹可墙面反弹；子弹外观不区分发射者；自己的子弹打回来也会淘汰自己。进攻时坦克会拉开距离、边走边打，并借墙挡住弹道，而不是站桩或贴脸冲锋。胜局得 1 分，平局相关坦克各 0.5 分；击杀本身不加分。

## 运行测试

需要 Node 18+。

```bash
cd /workspace/tank-arena
npm test
```

等价于 `node --test tests/*.test.js`。

## 项目结构

核心循环在 `js/game.js`，物理在 `js/physics.js`，迷宫在 `js/map.js`，共享走廊导航在 `js/navigation.js`，脚本运行时在 `js/script-runtime.js`，示例策略在 `js/scripts/`。

观测对局与线上观察的快照在 [`docs/observations/README.md`](docs/observations/README.md)。
