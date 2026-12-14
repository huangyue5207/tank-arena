# v57 隔墙神球子弹路径

回放渲染器现在会在隔墙神球片段中叠加子弹轨迹：

- 从发射开始到命中，按当前播放时间逐步绘制已飞过的轨迹；飞行过程中用半透明线预先标出完整路线。
- 完整路径使用深色描边加亮橙色线条，每次反弹点画白心橙圈。
- 轨迹末端绘制箭头，命中后保留约 2.6 秒再淡出，避免影响后续对局。
- 新回放保存 `bulletId`；旧回放的隔墙神球标记没有该字段时，会按发射时间、击杀时间和射手子弹自动回溯同一颗弹。

浏览器抽查 seed 108（GPT 隔墙两跳淘汰豆包）：

- 飞行中：`docs/observations/replay-highlight-v57/bank-shot-path-seed108-t2.20.png`
- 命中后完整路径：`docs/observations/replay-highlight-v57/bank-shot-path-seed108-t3.08.png`

`npm test` 共 164 项全部通过。
