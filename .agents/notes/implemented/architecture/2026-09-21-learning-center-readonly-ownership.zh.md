# 学习中心：全局只读归属与 lesson-id-only 读取

**决定：** 学习中心是全局只读表面，归属两处：`packages/taolu/learning` 拥有 Host Remote（catalog/lesson/video），`ui-taolu-research` 的 LearningWorkspace/LearningVideo 拥有工作区页面与受控视频页签。读取仅按 lesson id 面向 `assets/taolu/learning/`；`assetRoot` 是 cordis.yml 显式配置，不是代码常量。

**为什么 lesson-id-only：** 请求不携带路径，id 经加载后的 catalog 解析，每次文件读取都重新校验归一化后仍在根内。这让整条内容面对路径形输入不可达，是静态文件服务替代方案给不了的。

**为什么无 Session 状态：** 课程内容按部署版本化，不按会话隔离；投影会迫使所有读者穿过某一个会话的历史去取处处相同的内容。视频页签的 URL 来自 open 的 `params`，并在客户端复验 player.bilibili.com 白名单，任何 URL 都要同时通过 Host 与页签两道检查。

**范围边界：** 学习模块不参与研究 scope——`ModuleScopePicker` 与 `ModulePicker` 把它排除在 scope 计数外且不渲染勾选框。`packages/api/remotes/tsconfig.client.json` 需在账本允许时补 learning 引用。
