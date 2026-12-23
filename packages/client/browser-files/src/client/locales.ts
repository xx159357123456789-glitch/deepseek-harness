/** Local-browser directory access copy; authorization and transfer consequences are explicit. */
import type {} from '@deepseek-ai/dsh-client-ui-slots'

export const zh = {
  read: '授权本机读取', write: '授权本机写入', manage: '本机授权', close: '关闭', cancel: '拒绝', confirm: '同意本次操作',
  workspace: '添加本机工作区', workspaceHint: '选择一个本机文件夹作为新会话的工作区：读写都经此浏览器逐次确认。',
  workspaceDone: '已创建本机工作区「{title}」。在其中新建会话后，Agent 的读写都会经过这个浏览器的逐次确认。',
  manageCount: '本机授权（{count}）',
  title: '本机文件授权', description: '这里选择的是你电脑上的文件夹，不是服务器工作目录。',
  privacy: '文件内容、目录信息会在你逐次确认后发送至服务器和模型，并记录在当前会话。当前网站仍共用账号，不具备多人私密会话隔离。',
  lifetime: '只对当前浏览器和原会话有效。刷新、断线或撤销后需要重新授权；关闭网页后不能继续访问本机。',
  writeLimit: '写入仅支持新的文本报告（txt、md、csv、tsv、json、log），使用随机后缀的新文件名，不主动覆盖已有文件，不运行本机程序。',
  unsupported: '请使用 Chrome 或 Edge，通过 HTTPS 打开网页；当前浏览器不支持本机文件夹授权。',
  empty: '还没有本机授权。选择读取目录或单独选择写入目录后，将授权信息加入问题，再发送给 Agent。',
  readMode: '只读', writeMode: '仅新文件写入', revoke: '撤销', addDraft: '将授权信息加入问题',
  draftRead: '我在当前浏览器授权了本机读取目录「{label}」，授权 ID：{id}。如需查看目录或分段读取文件，请分别使用 browser_local_list 或 browser_local_read，并等待我在本机确认。它不是服务器路径。',
  draftWrite: '我在当前浏览器授权了本机写入目录「{label}」，授权 ID：{id}。如需保存文本报告，请使用 browser_local_write_text，等待我确认具体内容与新文件名；不要覆盖已有文件。它不是服务器路径。',
  reviewTitle: '确认本次本机文件操作', reviewList: 'Agent 请求查看目录信息', reviewRead: 'Agent 请求读取文件内容', reviewWrite: 'Agent 请求保存文本报告',
  folder: '授权文件夹', target: '目标', root: '所选目录', range: '字节范围：从 {offset} 开始，最多 {length} 字节（{encoding}）',
  writePreview: '将写入的完整文本', acknowledge: '我已核对目标和内容，同意本次操作；这不是长期自动访问许可。',
  readWarning: '返回的信息将进入服务器和模型，并保存在当前会话。敏感测序或个人信息请先确认授权和脱敏要求。',
  writeWarning: '只保存下面显示的新文本文件。浏览器无法提供跨所有本机程序的原子新建保证；写入一旦提交，取消或断线不能撤销。',
  busy: '正在处理…', error: '本机访问未完成（{code}）。请检查授权或重新选择目录。',
  exportDone: '本机已保存：{name}（{bytes} 字节）', draftBusy: '请等当前消息发送结束后，再加入授权信息。',
  accessHint: '读取与写入分别授权，每次操作需在这个浏览器确认。',
} as const
export type LocalFilesKey = keyof typeof zh
export const en: Record<LocalFilesKey, string> = {
  read: 'Allow local reading', write: 'Allow local writing', manage: 'Local access', close: 'Close', cancel: 'Deny', confirm: 'Allow this operation',
  workspace: 'Add local workspace', workspaceHint: 'Choose one local folder as the workspace for new sessions; every read and write is confirmed in this browser.',
  workspaceDone: 'Local workspace "{title}" created. Start a session inside it and the Agent reads and writes through this browser, one confirmation at a time.',
  manageCount: 'Local access ({count})',
  title: 'Local folder authorization', description: 'Choose a folder on this computer, not a server workspace.',
  privacy: 'After each explicit confirmation, file content or directory metadata is sent to the server and model and recorded in this session. The current shared login does not isolate private sessions between people.',
  lifetime: 'Valid only in this browser and the original session. Reload, disconnect, or revocation requires fresh authorization. The Agent cannot access this computer after the page closes.',
  writeLimit: 'Export new text reports only (txt, md, csv, tsv, json, log), using fresh randomly suffixed names. Existing files are not deliberately replaced and no local programs are run.',
  unsupported: 'Use Chrome or Edge over HTTPS. This browser cannot authorize local folders.',
  empty: 'No local folders are authorized. Choose a read folder or a separate write folder, add its authorization to your question, then send it to the Agent.',
  readMode: 'Read only', writeMode: 'New files only', revoke: 'Revoke', addDraft: 'Add authorization to question',
  draftRead: 'In this browser I authorized local reading of folder "{label}" with grant ID {id}. Use browser_local_list or browser_local_read for directory metadata or bounded byte windows and wait for my local confirmation. This is not a server path.',
  draftWrite: 'In this browser I authorized local writing to folder "{label}" with grant ID {id}. Use browser_local_write_text for a text report and wait for my confirmation of its exact content and fresh filename. Do not replace existing files. This is not a server path.',
  reviewTitle: 'Confirm this local file operation', reviewList: 'The Agent requests directory metadata', reviewRead: 'The Agent requests file content', reviewWrite: 'The Agent requests a new text report',
  folder: 'Authorized folder', target: 'Target', root: 'Selected folder', range: 'Byte window: offset {offset}, at most {length} bytes ({encoding})',
  writePreview: 'Complete text to write', acknowledge: 'I checked the target and content and allow this operation only, not ongoing automatic access.',
  readWarning: 'Returned information is sent to the server and model and saved in this session. Confirm authorization and de-identification requirements before sharing sensitive sequencing or personal information.',
  writeWarning: 'Save only the new text file shown below. Browser APIs cannot guarantee atomic new-file creation against every external local writer. Cancellation or disconnection cannot undo an already committed file.',
  busy: 'Working…', error: 'Local access did not complete ({code}). Check authorization or choose the folder again.',
  exportDone: 'Saved locally: {name} ({bytes} bytes)', draftBusy: 'Wait for the current message submission before adding authorization.',
  accessHint: 'Read and write permissions are separate. Confirm each operation in this browser.',
}
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { browserFiles: LocalFilesKey }
}
