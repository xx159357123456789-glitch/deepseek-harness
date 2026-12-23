# @deepseek-ai/dsh-taolu-learning

学习中心的 Host Remote：16 章 AI 研发培训课程草案与演示微课，仅按 lesson id
从版本化资产目录 `assets/taolu/learning/` 读取。

## 提供的能力

- `catalog`：全部章节与课程，含每节课的证据状态（`probed`/`candidate`/`todo`）。
- `lesson`：读取一节课的资料文档；`todo` 课程以 `learning/no-material` 拒绝。
- `video`：解析一节课的嵌入地址。仅接受 https 且 host 为
  `player.bilibili.com` 的 URL；普通 `www.bilibili.com/video` 页面与其他
  来源一律拒绝，客户端页签因此不需要自行二次校验。

## 边界

- 读取仅按 lesson id：请求不携带路径，id 经加载后的 catalog 解析，且每次
  文件读取都会重新校验归一化后仍在 `assetRoot` 之内。
- 资料文档上限 512 KiB；超限拒绝而非截断。
- 内容全局只读：不写 Session 状态、无投影、无模型工具。

## 配置

`taolu-learning-host` 接受一个 `assetRoot` 配置——存放 `catalog.json`
与 `lessons/` 的绝对目录。taolu-web bundle 将其指向仓库的
`assets/taolu/learning` 目录。
