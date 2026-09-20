# Agent Note: The scheme-answer panel's one input region, and files as a request input

Status: implemented

English | [中文](2026-09-16-qa-panel-file-upload.zh.md)

## Problem

The scheme-answer page carried the two texts one request could be submitted with — a scheme body and a customer question, each a textarea — and `qa_answer` accepted one text. That shape assumed the customer's questions arrive as text somebody retypes, while the material this panel exists for arrives as a docx in which the questions are often comments the customer attached to a paragraph. Reading such a document meant converting it by hand before pasting it, and the panel had no way to hand the platform a file at all: the public input action face could append attachment *ids*, but only the composer's own file picker could mint one.

## Decision

One input region in the panel, one action on the public input face, and one request input on `qa_answer`.

### The material is the only input, and the questions come out of it

The page's controls are one region: a drop target that takes several files at once, the picker beside it, and a textarea for pasted text. The customer-question field is gone. The service already extracts questions from a whole scheme — explicit questions, short titles without a question mark, challenge statements, confirmation markers, and docx comments — so a separate field asked the user to do work the pipeline does, and asked them to do it worse: a question a customer wrote in a comment is not something a user reliably retypes.

### Files reach a request through the composer's own intake

`InputActions` gains `addFiles(files)`, returning a discriminant: the ids it staged, or `unavailable` (no Session binding), `busy` (the draft refused admission mid-submission), or a refusal naming an unsupported image type or a failure message. `SessionStandardProps` gains a `fileUploads` hook over the staged files' upload states. Both are provided by `ui-conversation` from the same Session binding that already supplies `inputActions`, so a right-panel page stages files without reaching the Conversation service or importing another feature plugin's values.

One implementation serves both consumers: the hub's staging path does what the composer bar's file action always did — create the drafts (each file uploads on pick, not on send), admit their ids to the shell, and release the drafts the shell refused — and the composer bar's action now delegates to it, mapping the discriminant to the same localized strings it always returned. The panel distinguishes its own staged ids from the user's own draft: an attachment or draft text the panel did not create still refuses the submission rather than being replaced, and a staged file that is not yet `ready` holds the submit button.

The panel's staged ids are its own bookkeeping, not durable state: they live in the page's local state, and removing one drops that id from the draft through `inputActions.removeAttachment`. That path is the public action, not the composer rail's, so the browser-held upload object the Conversation service owns is released when the Session closes rather than at removal — recorded as a limitation of this package rather than fixed by widening the public action here.

### `qa_answer` reads files where the capability already exists

`qa_answer` takes `text`, `files` (saved paths, at most 16 per call), or both. The adapter reads `.txt` and `.md` as UTF-8 and hands a `.docx` to the qa-service checkout's own `readDocx` — the zero-dependency reader that already produces body paragraphs, comments with their authors and annotated paragraphs, and footnote, header, and footer text. Files merge in order under a numbered header, then the pasted text, into the one request text the service extracts questions from; that merged text is held to the same `maxTextChars` bound a pasted request is, measured at the only point its length is known. One new configuration field, `maxAnswerFileBytes`, is checked before a file is opened.

Three stable codes belong to the request rather than to the service, because the model handed over the path: `FILE_TYPE_UNSUPPORTED`, `FILE_UNREADABLE`, `FILE_TOO_LARGE`. A service return that breaks its published contract keeps `SERVICE_RESULT_INVALID`, so a deployment fault is never relabelled as a bad file. The run record and `TAOLU_QA_META_VERSION` are unchanged: the files' text is input to the service, not a field this package persists.

### What this deliberately does not do

No document parsing in the browser: the panel never sees the bytes, so it cannot pre-extract text and could not parse a docx without a new dependency and a second reading of the same formats. No PDF reader: a pdf is refused with a code naming the accepted types instead of being half-read. No knowledge, rules, or data move into this repository, because the service stays the one authority for extraction, classification, retrieval, and boundary gating.

The service's own file intake is not loaded. qa-service exports `intakeFromPaths`, which maps a docx comment to a question by its author's role and keeps our own reviewers' comments out of the question list; this adapter instead reads the docx and merges it into request text, so the extraction sees every comment as material. Measured on a shipped scheme template, that route asked four questions where the service's intake asked two. Nothing the service finds is lost — `tests/consistency.spec.ts` holds that against the real checkout — and using the intake path would mean this package owning the author-role decision the service already owns.

## Alternatives considered

**Extracting the file's text in the browser and submitting it as request text.** Rejected: the panel would need a second docx reader (the service's is Node-side, on `node:fs` and `node:zlib`), a PDF reader it does not have, and a new browser dependency for both — while still sending the same text the Host can read itself. It would also put the whole document through the composer draft, where the 30,000-character request bound would refuse material the file path never touches.

**Letting the model read the file and restate it in `text`.** Rejected: a docx is a zip, so the model's file tools return bytes it cannot parse, and a restated document is a second, lossy transcription of material the Host can read exactly.

**Giving the panel its own upload channel instead of an action on the composer's input face.** Rejected: it would duplicate the draft-creation and admission path the composer already owns, and a feature plugin reaching another feature plugin's service at runtime is what the client layering rules forbid; the public input action face is the seat every Session-scoped component already receives.

**Submitting without waiting for uploads.** Rejected: the composed request names a file whose bytes have not landed, so the Host call fails on a path that does not exist yet and the user learns about it from a composer notice rather than from the panel that asked.

## Consequences

- A deployment's qa-service checkout must now carry `src/docx.ts`: activation checks every module it loads, so a checkout without it fails under `SERVICE_ROOT_MISSING` rather than answering from a narrower reading.
- Several picked files are one material and one run. A question spanning two files is answered with both in view, and the panel presents one record.
- The composed request names the staged files and points at their saved paths; the paths themselves come from the attachment handle text the model receives in the same message, so the panel states the parameter, not the paths.
- No active Agent Note covered the panel's input surface or `qa_answer`'s request shape, so this decision supersedes none.
