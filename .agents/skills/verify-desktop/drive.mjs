import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { app, BrowserWindow, Menu } from 'electron'

async function drive() {
  const window = BrowserWindow.getAllWindows()[0]
  const page = window.webContents
  while (page.isLoading() || !page.getURL()) await delay(50)
  assert.equal(page.getURL(), 'dsh-app://shell/startup.html')
  assert(window.isVisible())
  const userData = app.getPath('userData')
  assert.equal(userData, join(process.env.HOME, 'userData'))
  const { id, messages } = await page.executeJavaScript('window.dshDesktop.locale()')
  const status = () => page.executeJavaScript('window.dshDesktop.backend.status()')
  let backend = await status()
  while (backend.phase === 'starting') {
    await delay(50)
    backend = await status()
  }
  assert.equal(backend.phase, 'error')
  assert.match(backend.message, /dsh desktop host|dsh-desktop-host/)
  console.log('Doctor PASS', process.pid, page.getURL(), id)

  const before = await page.executeJavaScript(`({
    lang: document.documentElement.lang,
    title: document.querySelector('#title').innerText,
    alert: document.querySelector('#error').innerText,
    visible: [...document.querySelectorAll('button')].filter(b => b.checkVisibility() && !b.disabled).map(b => b.innerText),
    focus: document.activeElement.id
  })`)
  assert.equal(before.lang, id)
  assert.equal(backend.profileRecovery, false)
  assert.equal(before.title, messages.startupFailed)
  assert.equal(before.alert, backend.message)
  assert.deepEqual(before.visible, [messages.restartApplication])
  const plugins = Menu.getApplicationMenu().items[0].submenu.items[0]
  assert.equal(plugins.label, messages.pluginsMenuPackagedOnly)
  assert.equal(plugins.enabled, false)
  assert.notEqual(before.focus, 'restart')
  window.focus()
  for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'Tab' })
  let focus = before.focus
  for (let attempt = 0; attempt < 40 && focus === before.focus; attempt++) {
    await delay(50)
    focus = await page.executeJavaScript('document.activeElement.id')
  }
  assert.equal(focus, 'restart')
  await page.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  const image = await page.capturePage()
  assert(!image.isEmpty())
  writeFileSync(join(process.env.PROOF, 'window.png'), image.toPNG())
  const state = {
    pid: process.pid, userData, version: app.getVersion(), url: page.getURL(), backend, before,
    plugins: { label: plugins.label, enabled: plugins.enabled }, action: 'Tab', focus,
  }
  writeFileSync(join(process.env.PROOF, 'state.json'), JSON.stringify(state, null, 2))
  console.log('Drive PASS', before.title, 'Tab ->', focus)
}

app.whenReady().then(drive).then(() => app.quit(), error => {
  console.error(error)
  app.exit(1)
})
