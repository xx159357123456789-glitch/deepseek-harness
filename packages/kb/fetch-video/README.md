---
description: "Video acquisition for the KB assistant: Bilibili subtitles with coverage verdicts, danmaku assist, duration rejection, and audio-fallback ASR"
kind: "package-group"
---

# kb/fetch-video

English | [中文](README.zh.md)

## Summary

Acquisition paths for video sources behind the KB ingest pipeline. Subtitle-first (B1): the Bilibili player API is queried with the login-state cookies, the preferred track (ai-zh first), and the mandatory coverage verdict — the KB-M0-002 probe found AI subtitles covering as little as 7% of a video, so every subtitle result carries `coverage` and `full`/`partial`. Danmaku (B3) is fetched as an assist corpus and stored as metadata, never as transcript content. Sources over the configured cap (60 minutes) are rejected with a persistent explanation (B4). When no subtitle track exists, the audio fallback (B2) downloads the best audio track, converts it to 16 kHz mono WAV, and speaks the OpenAI `/audio/transcriptions` dialect to the ASR endpoint configured in `~/.dsh/asr.json` (the B0-deployed local sherpa-onnx service).

Every failure names its acquisition stage (`metadata`, `cookies`, `track-list`, `no-track`, `subtitle-empty`, `subtitle-download`, `duration-limit`, `audio-download`, `asr-empty`, `asr-failed`) so the pipeline can persist exactly where acquisition stopped. All HTTP access and the download/convert process boundary are injectable; the unit tests run offline.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `fetchSubtitles` | Subtitle acquisition with coverage verdict and staged failures |
| `acquireAudioTranscript` | Audio fallback: download → convert → transcribe → coverage |
| `fetchDanmaku` | Danmaku count + assist sample |
| `computeCoverage` / `guardDuration` | Coverage measurement and the 60-minute rejection rule |
| `cookieHeaderFromNetscapeFile` | cookies.txt parsing for the API Cookie header |
| `parseSubtitleJson` / `parseSrt` | Payload parsers for both subtitle formats |

<a id="related-documentation"></a>
## Related documentation

- Probe evidence: `architect/audits/KB-M0-002-SUBTITLE-PROBE.md` (73.3% logged-in availability, 7%/19% coverage anomalies, danmaku 15/15)
- ASR endpoint contract: `~/.dsh/profiles/web/node_modules/dsh-video-storyboard/docs/asr-contract.md`
- Consumer: `packages/kb/pipeline`

<a id="dev-note"></a>
## Dev Note

- The subtitle path reads the live player API (`x/player/wbi/v2`) with the SESSDATA cookie; it is the same endpoint the M0 probe validated.
- The audio path shells out to yt-dlp (`-f ba`) and ffmpeg; both executables are resolved from PATH or overridden via `KbAudioPaths`.
