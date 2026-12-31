// Draws the stats card on my profile from live GitHub data. Runs every day from .github/workflows/stats.yml.
// Try it without GitHub: node stats.mjs --sample   |   The "warming up" card: node stats.mjs --empty
import { readFileSync, writeFileSync } from 'node:fs'

const LOGIN = process.env.GITHUB_REPOSITORY_OWNER || 'JimmySherpa'
const letters = JSON.parse(readFileSync(new URL('stats-letters.json', import.meta.url), 'utf8'))
const DAY = 864e5
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// ---- Data ----
async function ask(query) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'content-type': 'application/json', 'user-agent': 'profile-stats' },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  })
  const body = await res.json()
  if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub said ${res.status}: ${JSON.stringify(body.errors ?? body.message)}`)
  return body.data.user
}

async function load() {
  const user = await ask(`query($login:String!){user(login:$login){followers{totalCount}
    contributionsCollection{contributionYears}
    repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){totalCount nodes{languages(first:10,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}}}}}}`)
  const years = user.contributionsCollection.contributionYears
  const parts = years.map((y) => `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){contributionCalendar{weeks{contributionDays{date contributionCount}}}}`)
  const all = await ask(`query($login:String!){user(login:$login){${parts.join(' ')}}}`)
  const today = new Date().toISOString().slice(0, 10)
  const days = Object.values(all).flatMap((y) => y.contributionCalendar.weeks.flatMap((w) => w.contributionDays))
    .map((d) => ({ date: d.date, n: d.contributionCount })).filter((d) => d.date <= today)
  const sizes = {}
  for (const repo of user.repositories.nodes) for (const { size, node } of repo.languages.edges) {
    sizes[node.name] ??= { name: node.name, color: node.color, size: 0 }
    sizes[node.name].size += size
  }
  return { days, repos: user.repositories.totalCount, followers: user.followers.totalCount, langs: Object.values(sizes) }
}

function sample() {
  const end = Math.floor(Date.now() / DAY), days = []
  let r = 7
  const next = () => (r = (r * 16807) % 2147483647) / 2147483647
  for (let i = 420; i >= 0; i--) days.push({ date: new Date((end - i) * DAY).toISOString().slice(0, 10), n: next() < 0.45 ? 0 : Math.floor(next() ** 2 * 11 * (1 + Math.sin(i / 23))) })
  const lang = (name, color, size) => ({ name, color, size })
  return { days, repos: 12, followers: 3, langs: [lang('TypeScript', '#3178c6', 52), lang('JavaScript', '#f1e05a', 21), lang('Python', '#3572A5', 14), lang('CSS', '#663399', 8), lang('HTML', '#e34c26', 5)] }
}

export function summarise({ days, repos, followers, langs }) {
  days = [...days].sort((a, b) => a.date.localeCompare(b.date))
  let run = 0, longest = 0
  for (const d of days) longest = Math.max(longest, (run = d.n ? run + 1 : 0))
  // Today isn't over yet, so a quiet day so far doesn't end the streak.
  let current = 0
  for (let i = days.length - 1; i >= 0; i--) { if (days[i].n) current++; else if (i < days.length - 1) break }
  const recent = days.slice(-364), weeks = []
  for (let i = 0; i < recent.length; i += 7) weeks.push({ from: recent[i].date, to: recent[Math.min(i + 6, recent.length - 1)].date, n: recent.slice(i, i + 7).reduce((s, d) => s + d.n, 0) })
  const sum = (list) => list.reduce((s, d) => s + d.n, 0)
  const total = langs.reduce((s, l) => s + l.size, 0)
  const sorted = [...langs].sort((a, b) => b.size - a.size).map((l) => ({ name: l.name.replace(' Notebook', ''), color: l.color || '#80868c', share: l.size / total }))
  const top = sorted.slice(0, 5), rest = sorted.slice(5).reduce((s, l) => s + l.share, 0)
  if (rest >= 0.005) top.push({ name: 'Other', color: '#80868c', share: rest })
  return { year: sum(days.slice(-365)), all: sum(days), longest, current, weeks, best: weeks.reduce((a, b) => (b.n > a.n ? b : a), weeks[0]), repos, followers, langs: top }
}

// ---- Drawing ----
const THEMES = {
  light: { card: '#ffffff', panel: '#f3f4f5', ink: '#17191b', soft: '#54595e', line: '#d3d7db', head: '#17191b', onHead: '#f3f4f5', softHead: '#a5abb1', cell: '#17191b', digit: '#ffffff', bar: '#2456b0' },
  dark: { card: '#16191c', panel: '#1f2327', ink: '#eceef0', soft: '#a5abb1', line: '#353b41', head: '#2b3036', onHead: '#eceef0', softHead: '#a5abb1', cell: '#eceef0', digit: '#17191b', bar: '#6b9bec' },
}
const ORANGE = '#f59e0b'
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
let used = new Map() // each letter is stored once per picture, then reused
const glyph = (c, w) => letters[w][c] ?? letters[w]['?']
const width = (s, size, w = 500) => [...s].reduce((n, c) => n + (glyph(c, w)[0] * size) / 1000, 0)
function text(x, y, s, size, fill, w = 500, anchor = 'start') {
  s = String(s)
  if (anchor !== 'start') x -= width(s, size, w) / (anchor === 'middle' ? 2 : 1)
  let at = 0, out = ''
  for (const c of s) { const [adv, d] = glyph(c, w); if (d) { const id = `l${w}-${c.charCodeAt(0)}`; used.set(id, d); out += `<use href="#${id}" x="${at}"/>` } at += adv }
  return `<g fill="${fill}" transform="translate(${x.toFixed(1)} ${y}) scale(${size / 1000})">${out}</g>`
}
const rect = (x, y, w, h, r, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`
const stroke = (d, color, w, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
const day = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`

function gear(cx, cy, r, teeth, fill, hole, cls) {
  const p = []
  for (let i = 0; i < teeth * 4; i++) {
    const a = (2 * Math.PI * i) / (teeth * 4), q = i % 4 < 2 ? r : r * 0.8
    p.push(`${(cx + q * Math.cos(a)).toFixed(1)} ${(cy + q * Math.sin(a)).toFixed(1)}`)
  }
  return `<g class="${cls}" style="transform-origin:${cx}px ${cy}px"><path fill="${fill}" d="M${p.join('L')}Z"/><circle cx="${cx}" cy="${cy}" r="${r * 0.32}" fill="${hole}"/></g>`
}

// The cat that runs the machine. Drawn in a 320 by 212 window.
function cat(x, y) {
  const K = '#17191b', E = '#ffe14d'
  return `<g transform="translate(${x} ${y})"><clipPath id="w"><rect width="320" height="212" rx="12"/></clipPath><g clip-path="url(#w)">${rect(0, 0, 320, 212, 0, ORANGE)}
${gear(48, 52, 56, 12, '#e08c04', ORANGE, 'g1')}${gear(284, 84, 66, 14, '#e08c04', ORANGE, 'g2')}
<g class="tail">${stroke('M206 176q52 4 46 -40q-4 -24 14 -30', K, 15)}</g>
<path d="M104 200q-4 -82 56 -82t56 82z" fill="${K}"/>
<g class="nod"><path d="M110 84L107 30q0 -7 7 -3L142 46q18 -5 36 0L206 27q7 -4 7 3L210 84q0 48 -50 48t-50 -48z" fill="${K}"/>
<path d="M116 42l2 26 14 -14zM204 42l-2 26 -14 -14z" fill="#5a6067"/>
<g class="blink"><ellipse cx="138" cy="84" rx="15" ry="16" fill="${E}"/><ellipse cx="182" cy="84" rx="15" ry="16" fill="${E}"/><ellipse class="look" cx="138" cy="86" rx="5" ry="12" fill="${K}"/><ellipse class="look" cx="182" cy="86" rx="5" ry="12" fill="${K}"/></g>
<path d="M155 104h10l-5 6z" fill="#e58aa0"/>${stroke('M160 110q-1 8 -9 7M160 110q1 8 9 7', '#8d949b', 2)}${stroke('M112 100l-28 -5M112 108l-28 5M208 100l28 -5M208 108l28 5', K, 2.4)}</g>
<path d="M98 136h124q6 0 6 6l6 58H86l6 -58q0 -6 6 -6z" fill="#eceef0" stroke="${K}" stroke-width="3"/>${stroke('M150 160l-10 9 10 9M170 160l10 9 -10 9', K, 4)}
<g class="p1">${rect(92, 186, 34, 18, 9, K)}</g><g class="p2">${rect(194, 186, 34, 18, 9, K)}</g>${rect(0, 200, 320, 12, 0, '#b56f00')}</g></g>`
}

function counter(x, y, value, label, c, id) {
  const digits = value === null ? ['-', '-', '-'] : [...String(value)], W = 32, H = 46
  let out = ''
  digits.forEach((d, i) => {
    const px = x + i * (W + 4)
    if (d === '-') { out += rect(px, y, W, H, 6, c.cell) + rect(px + 10, y + 22, 12, 3, 1, c.digit); return }
    // Rolls down from 0 to the digit, like a mechanical counter.
    const reel = Array.from({ length: Number(d) + 1 }, (_, n) => text(px + W / 2, y + 34 + n * H, n, 31, c.digit, 700, 'middle')).join('')
    out += `<clipPath id="${id}${i}"><rect x="${px}" y="${y}" width="${W}" height="${H}" rx="6"/></clipPath>${rect(px, y, W, H, 6, c.cell)}<g clip-path="url(#${id}${i})"><g transform="translate(0 ${-d * H})"><g class="reel" style="--d:${d * H}px;animation-delay:${(0.2 + i * 0.13).toFixed(2)}s">${reel}</g></g></g>`
  })
  return out + text(x, y + H + 25, label, 19, c.soft)
}

function weekly(x, y, w, s, c) {
  const H = 84, list = s?.weeks ?? Array.from({ length: 52 }, () => ({ n: 0 })), max = Math.max(1, ...list.map((k) => k.n)), step = w / list.length
  let out = text(x, y, 'Week by week', 21, c.ink, 700)
  if (s?.best?.n) out += text(x + w, y, `Best: ${s.best.n} from ${day(s.best.from)}`, 19, c.soft, 500, 'end')
  list.forEach((k, i) => {
    const h = k.n ? Math.max(5, (k.n / max) * H) : 3
    out += rect((x + i * step).toFixed(1), (y + 18 + H - h).toFixed(1), (step - 3).toFixed(1), h.toFixed(1), 2, k.n ? (k === s.best ? ORANGE : c.bar) : c.line, `class="bar" style="animation-delay:${(0.3 + i * 0.015).toFixed(2)}s"`)
  })
  return out
}

function languages(x, y, w, s, c, cols) {
  let out = text(x, y, 'Languages in my public code', 21, c.ink, 700), at = x
  out += `<clipPath id="pipe"><rect x="${x}" y="${y + 16}" width="${w}" height="18" rx="9"/></clipPath><g clip-path="url(#pipe)">${rect(x, y + 16, w, 18, 0, c.line)}<g class="fill">`
  for (const l of s?.langs ?? []) { out += rect(at.toFixed(1), y + 16, Math.max(1, l.share * w - 2).toFixed(1), 18, 0, l.color); at += l.share * w }
  out += '</g></g>'
  ;(s?.langs ?? []).forEach((l, i) => {
    const lx = x + (i % cols) * (w / cols), ly = y + 63 + Math.floor(i / cols) * 29, pct = l.share < 0.01 ? '<1%' : `${Math.round(l.share * 100)}%`
    out += `<circle cx="${lx + 7}" cy="${ly - 6}" r="6" fill="${l.color}" stroke="${c.line}"/>` + text(lx + 21, ly, l.name, 19, c.ink) + text(lx + 27 + width(l.name, 19), ly, pct, 19, c.soft)
  })
  return out
}

const CSS = `
.reel{animation:reel 1.1s cubic-bezier(.3,1.25,.5,1) both}@keyframes reel{from{transform:translateY(var(--d))}}
.bar{transform-box:fill-box;transform-origin:50% 100%;animation:bar .6s cubic-bezier(.3,1.5,.5,1) both}@keyframes bar{from{transform:scaleY(0)}}
.fill{transform-box:fill-box;transform-origin:0 0;animation:fill 1.2s cubic-bezier(.3,0,.2,1) .5s both}@keyframes fill{from{transform:scaleX(0)}}
.g1{animation:spin 12s linear infinite}.g2{animation:spin 14s linear infinite reverse}@keyframes spin{to{transform:rotate(360deg)}}
.tail{transform-origin:206px 176px;animation:tail 2.4s ease-in-out infinite alternate}@keyframes tail{from{transform:rotate(-7deg)}to{transform:rotate(9deg)}}
.nod{transform-origin:160px 130px;animation:nod 4s ease-in-out infinite}@keyframes nod{0%,60%,100%{transform:none}70%{transform:rotate(-5deg)}85%{transform:rotate(4deg)}}
.blink{transform-origin:160px 84px;animation:blink 4s infinite}@keyframes blink{0%,44%,50%,100%{transform:none}47%{transform:scaleY(.08)}}
.look{animation:look 6s ease-in-out infinite}@keyframes look{0%,35%,100%{transform:none}45%,60%{transform:translateX(-5px)}70%,88%{transform:translateX(5px)}}
.p1,.p2{animation:tap .32s ease-in-out infinite alternate}.p2{animation-delay:-.32s}@keyframes tap{to{transform:translateY(-6px)}}
.led{animation:led 2s steps(1) infinite}@keyframes led{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`

export function draw(theme, phone, s, now = new Date()) {
  used = new Map()
  const c = THEMES[theme], W = phone ? 490 : 1000, H = phone ? 1030 : 564, pad = phone ? 24 : 32
  const status = s ? (phone ? day(now.toISOString()) : `Live from GitHub, ${day(now.toISOString())}`) : 'Warming up'
  let b = rect(0, 0, W, H, 0, c.card) + rect(0, 0, W, 60, 0, c.head)
  b += `<circle class="led" cx="${pad + 8}" cy="30" r="8" fill="${s ? '#3ecf8e' : ORANGE}"/>` + text(pad + 28, 37, 'jimmy.stats()', 22, c.onHead, 700) + text(W - pad, 37, status, 19, c.softHead, 500, 'end')
  const cx = phone ? 85 : pad
  b += cat(cx, 88)
  const ny = 350
  b += phone ? text(W / 2, ny, 'Jimmy Sherpa', 36, c.ink, 700, 'middle') + text(W / 2, ny + 32, 'Full-stack developer', 22, c.soft, 500, 'middle') : text(pad, ny, 'Jimmy Sherpa', 38, c.ink, 700) + text(pad, ny + 34, 'Full-stack developer', 23, c.soft)
  const facts = [['Public repos', s?.repos], ['Followers', s?.followers], ['Streak right now', s && `${s.current} ${s.current === 1 ? 'day' : 'days'}`]]
  const rx = phone ? pad : 392, rw = W - pad - rx
  if (!phone) facts.forEach(([k, v], i) => { const y = 432 + i * 38; b += rect(pad, y - 25, 320, 1.5, 0, c.line) + text(pad, y, k, 20, c.soft) + text(pad + 320, y, v ?? '-', 20, c.ink, 700, 'end') })
  const top = phone ? 416 : 90, col = phone ? 230 : 300
  b += counter(rx, top, s && s.year, 'Contributions, last year', c, 'a') + counter(rx + col, top, s && s.all, 'Contributions, all time', c, 'b')
  b += counter(rx, top + 92, s && s.best.n, 'In my best week', c, 'c') + counter(rx + col, top + 92, s && s.longest, 'Longest streak, days', c, 'd')
  let y = top + 214
  b += weekly(rx, y, rw, s, c)
  y += 144
  b += languages(rx, y, rw, s, c, phone ? 2 : 3)
  if (phone) facts.forEach(([k, v], i) => { const fy = y + 170 + i * 32; b += rect(pad, fy - 23, rw, 1.5, 0, c.line) + text(pad, fy, k, 19, c.soft) + text(W - pad, fy, v ?? '-', 19, c.ink, 700, 'end') })
  const label = s ? `GitHub stats: ${s.year} contributions in the last year, ${s.all} all time, best week ${s.best.n}, longest streak ${s.longest} days. Languages: ${s.langs.map((l) => `${l.name} ${Math.round(l.share * 100)}%`).join(', ')}.` : 'GitHub stats, updating soon.'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}"><style>${CSS}</style><defs><clipPath id="card"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="16"/></clipPath>${[...used].map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('')}</defs><g clip-path="url(#card)">${b}</g><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="16" fill="none" stroke="${c.line}" stroke-width="2"/></svg>`
}

const mode = process.argv[2]
const stats = mode === '--empty' ? null : summarise(mode === '--sample' ? sample() : await load())
for (const theme of ['light', 'dark']) for (const phone of [false, true]) writeFileSync(`stats${phone ? '-phone' : ''}-${theme}.svg`, draw(theme, phone, stats))
console.log(stats ? { ...stats, weeks: stats.weeks.length } : 'empty card')
