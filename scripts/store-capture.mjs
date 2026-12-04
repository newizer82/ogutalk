// ── 스토어 스크린샷 원본 찍기 (폰 없이) ─────────────────────────
// node scripts/store-capture.mjs <출력폴더>     (개발 서버 npm run dev 가 5173 에 떠 있어야 한다)
//
// 설치된 크롬을 원격 제어(CDP)로 띄워 360×780 화면을 3배(1080×2340)로 찍는다 — 폰 캡처와 같은 크기.
// 의존성을 늘리지 않으려고 playwright 대신 크롬 원격 제어 + node 내장 WebSocket 을 쓴다.
//
// 시계는 오늘 15:59 로 고정하고 예시 기록을 넣는다. 실제 개인 기록·할일은 들어가지 않는다
// (프로필도 새로 만든다). 할일은 비로그인 내장 예시(기획서 작성 · 운동 30분)만 나온다.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OUT = process.argv[2] ?? 'store/capture'
const URL = 'http://localhost:5173/'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9333
fs.mkdirSync(OUT, { recursive: true })

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ogu-store-'))
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--hide-scrollbars', '--no-first-run', '--lang=ko-KR', 'about:blank',
], { stdio: 'ignore' })

const sleep = ms => new Promise(r => setTimeout(r, ms))
let target
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200)
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.type === 'page') } catch {}
}
if (!target) throw new Error('크롬 원격 제어에 붙지 못했다')

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise(r => ws.addEventListener('open', r, { once: true }))
let seq = 0
const pending = new Map()
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
})
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq
  pending.set(id, m => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)))
  ws.send(JSON.stringify({ id, method, params }))
})
const run = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value

// 시계 고정 — 오늘 15:59:20 부터 흐르게 한다 (알람 팝업이 "15:59 곧 4시예요" 가 된다)
const FAKE = `(() => {
  const real = Date, base = new real(); base.setHours(15, 59, 20, 0)
  const shift = base.getTime() - real.now()
  class D extends real { constructor(...a) { super(...(a.length ? a : [real.now() + shift])) } static now() { return real.now() + shift } }
  globalThis.Date = D
})()`

// 예시 하루 — 오전엔 일, 점심엔 쉼, 오후엔 다시 일. 마지막 두 칸은 다르게 둬서 "집중 중" 이 되지 않게 한다
// (집중이면 팝업이 AI 질문을 숨긴다)
const SEED = `(() => {
  const day = new Date(); day.setHours(0, 0, 0, 0)
  const at = (h, m) => new Date(day.getTime() + (h * 60 + m) * 60000).toISOString()
  const plan = [['work',7,30],['learning',8,0],['connect',8,30],['work',9,0],['work',9,30],['ai',10,0],['work',10,30],
    ['work',11,0],['connect',11,30],['consume',12,0],['consume',12,30],['work',13,0],['ai',13,30],['learning',14,0],
    ['connect',14,30],['consume',15,0],['work',15,30]]
  localStorage.setItem('ogu_local_checkins', JSON.stringify(plan.map(([t, h, m]) => ({ activity_type: t, alarm_hour: h, created_at: at(h, m) })).reverse()))
  localStorage.setItem('ogu_onboarded', '1')
  return plan.length
})()`

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 3, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE })
// 배너가 넘어가는 순간에 찍히면 두 장이 겹쳐 나온다 → "애니메이션 줄이기" 로 멈춰 둔다
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

const shoot = async name => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'))
  console.log('  ✓', name)
}
const go = async () => { await send('Page.navigate', { url: URL }); await sleep(4500) }

await go()
console.log('  예시 기록', await run(SEED), '칸')
await go()
// 첫 방문 안내·설치 권유 같은 겹침 화면이 있으면 닫는다 (텍스트로 찾는다)
await run(`[...document.querySelectorAll('button')].filter(b => /^(안 할래요|닫기|나중에)$/.test(b.innerText.trim())).forEach(b => b.click())`)
await sleep(800)
console.log('  홈:', await run(`document.body.innerText.slice(0, 120).replace(/\\n+/g, ' | ')`))
await shoot('s2-home.png')

// 미션 — 세 개를 다 해낸 모습. 미션 카드가 화면 맨 위에 오게 내린다 (카드 경계에서 멈춘다)
await run(`(async () => {
  // 미션 한 줄은 문구가 든 버튼이다 — "다시 뽑기" 가 있는 카드 안에서 문구 버튼 셋을 누른다
  const hint = [...document.querySelectorAll('div')].find(d => d.childElementCount === 0 && d.innerText?.trim().startsWith('하나에 5분이면'))
  let card = hint; while (card && card.querySelectorAll('button').length < 4) card = card.parentElement
  const rows = [...card.querySelectorAll('button')].filter(b => !b.getAttribute('aria-label') && !/다시 뽑기/.test(b.innerText))
  for (const b of rows.slice(0, 3)) { b.click(); await new Promise(r => setTimeout(r, 400)) }
  window.scrollTo(0, card.getBoundingClientRect().top + scrollY - 14)   // 위 카드가 반쯤 걸리면 고장난 화면처럼 보인다
})()`)
await sleep(1200)
console.log('  미션:', await run(`document.body.innerText.match(/오늘의 추천 미션[\\s\\S]{0,140}/)?.[0]?.replace(/\\n+/g, ' | ')`))
await shoot('s7-mission.png')
await run(`window.scrollTo(0, 0)`)
await sleep(400)

await run(`window.__oguFire?.()`)
await sleep(2500)
console.log('  팝업:', await run(`document.body.innerText.match(/\\d\\d:\\d\\d[\\s\\S]{0,160}/)?.[0]?.replace(/\\n+/g, ' | ')`))
await shoot('s1-alarm.png')

ws.close()
chrome.kill()
