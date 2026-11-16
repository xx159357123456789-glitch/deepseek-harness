---
description: "AI 知识助手的视频获取：B 站字幕带覆盖率判定、弹幕辅助、时长拒收、音频兜底转写"
kind: "package-group"
---

# kb/fetch-video

[English](README.md) | 中文

## Summary

KB 入库管线的视频获取路径。字幕优先（B1）：带登录态 cookies 查 B 站 player API，选偏好轨（ai-zh 优先），并给出强制覆盖率判定——KB-M0-002 探测发现 AI 字幕最低只覆盖一条视频的 7%，所以每条字幕结果都带 `coverage` 与 `full`/`partial`。弹幕（B3）作为辅助语料取回并只存元数据，绝不当作台词内容。超过上限（60 分钟）的来源被拒收并留持久说明（B4）。无字幕轨时走音频兜底（B2）：下载最佳音轨、转 16 kHz 单声道 WAV、以 OpenAI `/audio/transcriptions` 方言调 `~/.dsh/asr.json` 配置的 ASR 端点（B0 部署的本地 sherpa-onnx 服务）。

每一步失败都指明所处环节（`metadata`、`cookies`、`track-list`、`no-track`、`subtitle-empty`、`subtitle-download`、`duration-limit`、`audio-download`、`asr-empty`、`asr-failed`），管线据此持久化「获取停在哪」。HTTP 访问与下载/转换的进程边界均可注入；单元测试离线运行。

## Table of Contents

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `fetchSubtitles` | 字幕获取 + 覆盖率判定 + 分环节失败 |
| `acquireAudioTranscript` | 音频兜底：下载 → 转换 → 转写 → 覆盖率 |
| `fetchDanmaku` | 弹幕计数 + 辅助样本 |
| `computeCoverage` / `guardDuration` | 覆盖率测量与 60 分钟拒收规则 |
| `cookieHeaderFromNetscapeFile` | cookies.txt 解析为 API Cookie 头 |
| `parseSubtitleJson` / `parseSrt` | 两种字幕格式的载荷解析 |

<a id="related-documentation"></a>
## 相关文档

- 探测证据：`architect/audits/KB-M0-002-SUBTITLE-PROBE.md`（登录态 73.3%、7%/19% 覆盖异常、弹幕 15/15）
- ASR 端点契约：`~/.dsh/profiles/web/node_modules/dsh-video-storyboard/docs/asr-contract.md`
- 消费方：`packages/kb/pipeline`

<a id="dev-note"></a>
## 开发注记

- 字幕路径读的是 M0 探测验证过的同一 player API（`x/player/wbi/v2`），带 SESSDATA cookie。
- 音频路径经子进程调 yt-dlp（`-f ba`）与 ffmpeg；两个可执行文件从 PATH 解析，或经 `KbAudioPaths` 覆写。
