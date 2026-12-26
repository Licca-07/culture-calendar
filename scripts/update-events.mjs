#!/usr/bin/env node
/**
 * Fetch Tokyo/Kyoto culture events from official pages and rewrite public/events.json.
 * Personal calendar updater: stores title, dates, venue, and a link back to the source.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCES_PATH = join(ROOT, 'data/sources.json')
const EVENTS_PATH = join(ROOT, 'public/events.json')
const STATUS_PATH = join(ROOT, 'public/update-status.json')
const UA = 'CultureCalendarPersonal/1.0 (personal calendar; polite fetch)'
const FETCH_GAP_MS = 350
const FETCH_TIMEOUT_MS = 20000
const HORIZON_MONTHS = 18

const TOKYO_HINTS = [
  '東京', '渋谷', '新宿', '六本木', '銀座', '上野', '池袋', '恵比寿', '代官山', '下北沢',
  '武道館', '東京ドーム', '有明', '豊洲', 'お台場', 'Zepp', 'LIQUIDROOM', 'リキッドルーム',
  'Spotify O-', 'WWW', 'Billboard Live TOKYO', 'ガーデンシアター', '横浜', '神奈川',
  'Kアリーナ', 'ぴあアリーナ', '幕張', '千葉', 'ららアリーナ', 'LaLa arena', 'KT Zepp',
  '東京ガーデン', 'NHKホール', '国際フォーラム', '豊洲PIT', '代々木', 'TOKYO', 'Tokyo',
]
const KYOTO_HINTS = ['京都', 'ロームシアター', 'KYOTO MUSE', '磔磔', '京都FANJ', 'KYOTO', 'Kyoto']
const DROP_TITLE = /https?:|www\.|wp-content|\.jpe?g|\.png|\.webp|view more|read more|チケット|募集|申込|採用|必着|お知らせ|一覧|詳細へ|詳細を|ワークショップ|講演会|シンポジウム|建築ツアー|ギャラリートーク|先行|発売|受付期間|応募/i
const TICKET_CONTEXT = /チケット|先行|発売|受付|トレード|応募|販売期間|一般発売|抽選/
const WEEKDAY = String.raw`(?:\s*(?:\[[^\]]{1,12}\]|［[^］]{1,12}］|\([^)]{1,12}\)|（[^）]{1,12}）|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\.?))?`
const OTHER_CITY = /北海道|大阪|福岡|名古屋|札幌|仙台|神戸|広島|沖縄|宮城|愛知|新潟|静岡|金沢|香川|福井|岡山|Fukuoka|Osaka|Nagoya|Sapporo|Namba|Kobe|Sendai/
const RANGE_SEP = String.raw`\s*[～〜~\-－—―–]\s*`

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function todayJst() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function addMonthsIso(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 + months, d))
  return date.toISOString().slice(0, 10)
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function isoDate(year, month, day) {
  if (!year || !month || !day) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

function compactYmd(value) {
  const raw = String(value || '').replace(/\D/g, '')
  if (raw.length !== 8) return null
  return isoDate(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)), Number(raw.slice(6, 8)))
}

function slashYmd(value) {
  const match = String(value || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/)
  if (!match) return null
  return isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
}

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|dt|dd)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/-->/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .replace(/[ \t]{2,}/g, ' '),
  )
}

function flatten(text) {
  return text.replace(/\s+/g, ' ').trim()
}

function normalizeDates(text) {
  return flatten(text)
    .replace(/(\d)\s*年\s*/g, '$1年')
    .replace(/(\d)\s*月\s*/g, '$1月')
    .replace(/(\d)\s*日/g, '$1日')
    .replace(/(\d{4})\.\s+/g, '$1.')
    .replace(/(\d)\.\s+(\d)/g, '$1.$2')
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
}

function cleanTitle(value) {
  let title = flatten(decodeEntities(String(value || '')))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s*(詳細へ|チケット案内|チケットを購入する|Read More|View more).*$/i, '')
    .replace(/\s*[0-9０-９]?F\s*展示室.*$/i, '')
    .replace(/\s*展示室.*$/, '')
    .replace(/\s*B?\dF$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  const prefix = /^(?:\[[^\]]{1,8}\]|［[^］]{1,8}］|\([^)]{1,8}\)|（[^）]{1,8}）|(?:mon|tue|wed|thu|fri|sat|sun)\.?|開催中|開催予定|無料|CURRENT|UPCOMING|の展覧会|のイベント|今後の展覧会予定|過去の展覧会|開催中の展覧会|これから開催される展覧会|コレクション・ギャラリー|Now On|MORE PICK-UPS|おすすめ情報|ALL|主催展|共催展|パブリックアート|年毎に絞り込む|今年度の展覧会カレンダー|リセット|森美術館オンラインショップ|東京シティビュー|&|～)\s*/i
  for (let i = 0; i < 8 && prefix.test(title); i += 1) title = title.replace(prefix, '').trim()
  title = title.replace(/^\.\d{1,2}\.\d{1,2}\s*[～〜~\-－]\s*/, '')
  title = title.replace(/^(?:20\d{2}\s+)+/, '')
  title = title.replace(/^\d{2}\s+/, '')
  title = title.replace(/^b\s+/, '')
  if (title.length > 90) {
    const cut = Math.max(title.lastIndexOf('特別展'), title.lastIndexOf('特集展示'), title.lastIndexOf('企画展'))
    if (cut >= 0) title = title.slice(cut).trim()
  }
  return title.trim()
}

function usableTitle(title) {
  if (!title || title.length < 4 || title.length > 140) return false
  if (/検索|絞り込む|PICK-UPS|おすすめ情報|トーク|年\d{4}年|コレクションルーム予定/.test(title)) return false
  if (DROP_TITLE.test(title)) return false
  if (/[。]|ます|について|お知らせ|休室|貸出|構成されます/.test(title)) return false
  if (/^(?:mon|tue|wed|thu|fri|sat|sun)\.?$/i.test(title)) return false
  if (/^\d/.test(title) && !/\p{L}/u.test(title)) return false
  if (/詳細はこちら|開催予定のイベント|出展品募集|年度\s*予定/.test(title)) return false
  if (!/[\p{L}\p{N}]/u.test(title)) return false
  if (/^(展示室|ホール|会場|東京|京都)$/.test(title)) return false
  return true
}

function titleBefore(text, index, prevEnd = 0) {
  let chunk = text.slice(Math.max(prevEnd, index - 120), index)
  chunk = chunk
    .replace(/(?:開催中|開催予定|無料|詳細へ|Now On)\s*$/g, '')
    .replace(/^.*(?:開催中の展覧会・上映|開催中の展覧会|これからの展覧会|開催予定の展覧会|これまでの展覧会)\s*/g, '')
    .replace(/^.*?\d{4}年\d{1,2}月\d{1,2}日.*?(?:\d{1,2}日(?:\s*[（(][^）)]+[）)])?)\s*/, '')
    .replace(/^.*?\d{4}\.\d{1,2}\.\d{1,2}.*?\d{1,2}\.\d{1,2}(?:\s*(?:sun|mon|tue|wed|thu|fri|sat)\.?)?\s*/i, '')
    .replace(/会場［[^］]*］/g, ' ')
    .replace(/開幕まで\d+日/g, ' ')
    .replace(/終了まで\d+日/g, ' ')
    .replace(/入場自由|チケット購入/g, ' ')
    .replace(/\b(?:COURT|CUBE)\b/g, ' ')
    .replace(/^\d+\s*/, '')
  return cleanTitle(chunk)
}

function finishRange(startYear, startMonth, startDay, endYear, endMonth, endDay) {
  const start = isoDate(startYear, startMonth, startDay)
  let year = endYear || startYear
  let month = endMonth || startMonth
  let end = isoDate(year, month, endDay)
  if (start && end && end < start && !endYear) {
    end = isoDate(startYear + 1, month, endDay)
  }
  if (!start || !end) return null
  return { start, end }
}

function extractRanges(text) {
  const ranges = []
  const patterns = [
    new RegExp(
      String.raw`(\d{4})年(\d{1,2})月(\d{1,2})日${WEEKDAY}${RANGE_SEP}(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日`,
      'g',
    ),
    new RegExp(
      String.raw`(\d{4})\.(\d{1,2})\.(\d{1,2})${WEEKDAY}${RANGE_SEP}(?:(\d{4})\.)?(\d{1,2})\.(\d{1,2})`,
      'gi',
    ),
    new RegExp(
      String.raw`(\d{1,2})\.(\d{1,2})\s*(?:MON|TUE|WED|THU|FRI|SAT|SUN)${RANGE_SEP}(\d{1,2})\.(\d{1,2})\s*(?:MON|TUE|WED|THU|FRI|SAT|SUN)\s*(\d{4})`,
      'gi',
    ),
    /(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:MON|TUE|WED|THU|FRI|SAT|SUN)\.?\s*[–-]\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/gi,
    /(?:MON|TUE|WED|THU|FRI|SAT|SUN)\.\s*(\d{1,2})\/(\d{1,2})\s*[–-]\s*(?:MON|TUE|WED|THU|FRI|SAT|SUN)\.\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/gi,
  ]

  const jp = patterns[0]
  let match
  while ((match = jp.exec(text))) {
    const range = finishRange(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      match[4] ? Number(match[4]) : null,
      match[5] ? Number(match[5]) : null,
      Number(match[6]),
    )
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  const dotted = patterns[1]
  while ((match = dotted.exec(text))) {
    const range = finishRange(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      match[4] ? Number(match[4]) : null,
      Number(match[5]),
      Number(match[6]),
    )
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  const tiff = patterns[2]
  while ((match = tiff.exec(text))) {
    const year = Number(match[5])
    const range = finishRange(year, Number(match[1]), Number(match[2]), year, Number(match[3]), Number(match[4]))
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  const slash = patterns[3]
  while ((match = slash.exec(text))) {
    const range = finishRange(
      Number(match[3]),
      Number(match[1]),
      Number(match[2]),
      Number(match[6]),
      Number(match[4]),
      Number(match[5]),
    )
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  const fwt = patterns[4]
  while ((match = fwt.exec(text))) {
    const year = Number(match[5])
    const startMonth = Number(match[1])
    const endMonth = Number(match[3])
    const startYear = endMonth < startMonth ? year - 1 : year
    const range = finishRange(startYear, startMonth, Number(match[2]), year, endMonth, Number(match[4]))
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  const multi = /(\d{4})年(\d{1,2})月\s*(\d{1,2})日(?:（[^）]+）|\([^)]+\))?(?:\s*[・･]\s*\d{1,2}日(?:（[^）]+）|\([^)]+\))?)+/g
  while ((match = multi.exec(text))) {
    const days = [...match[0].matchAll(/(\d{1,2})日/g)].map((item) => Number(item[1]))
    const range = finishRange(Number(match[1]), Number(match[2]), Math.min(...days), Number(match[1]), Number(match[2]), Math.max(...days))
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }

  return ranges.sort((a, b) => a.index - b.index)
}

function yearFromPage(text, fallbackYear) {
  const match = text.match(/20\d{2}/)
  return match ? Number(match[0]) : fallbackYear
}

function extractMonthDayRanges(text, year) {
  const ranges = []
  const re = new RegExp(
    String.raw`(\d{1,2})月(\d{1,2})日${WEEKDAY}${RANGE_SEP}(?:(\d{1,2})月)?(\d{1,2})日`,
    'g',
  )
  let match
  while ((match = re.exec(text))) {
    const startMonth = Number(match[1])
    const endMonth = match[3] ? Number(match[3]) : startMonth
    const endYear = endMonth < startMonth ? year + 1 : year
    const range = finishRange(year, startMonth, Number(match[2]), endYear, endMonth, Number(match[4]))
    if (range) ranges.push({ ...range, index: match.index, length: match[0].length })
  }
  return ranges
}

async function fetchText(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/json,application/rss+xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`${response.status} ${url}`)
    return { url: response.url, html: await response.text() }
  } finally {
    clearTimeout(timer)
  }
}

function keepEvent(event, today, horizon) {
  return Boolean(event.end >= today && event.start <= horizon && event.title && event.start && event.end)
}

function sourceAllows(source, title, pageText) {
  if (source.dropIf?.some((token) => title.includes(token))) return false
  if (source.keepIf && !source.keepIf.some((token) => title.includes(token))) return false
  if (source.titleMustInclude && !source.titleMustInclude.some((token) => `${title} ${pageText}`.includes(token))) {
    return false
  }
  return true
}

function makeEvent({ source, type, title, start, end, url, venue, city, artists }) {
  return {
    id: `${source.id || artists?.[0]}-${start}-${slugify(title)}`,
    title,
    type,
    city: city || source.city,
    venue: venue || source.venue || source.name,
    start,
    end,
    url,
    source: source.id || 'official',
    ...(artists ? { artists } : {}),
    notes: '公式ページから自動取得',
  }
}

function eventsFromHtml(page, source, type) {
  const text = normalizeDates(htmlToText(page.html))
  const found = []
  let prevEnd = 0
  for (const range of extractRanges(text)) {
    const title = titleBefore(text, range.index, prevEnd)
    const context = text.slice(Math.max(prevEnd, range.index - 40), range.index)
    prevEnd = range.index + range.length
    if (!sourceAllows(source, `${context} ${title}`, text)) continue
    const display = cleanTitle(
      title
        .replace(/森美術館オンラインショップ|東京シティビュー|森美術館/g, ' ')
        .replace(/名品ギャラリー：特別企画・特集展示/g, ' ')
        .replace(/コレクションルーム|パブリックアート/g, ' ')
        .replace(/(?:企画展|特別展|小企画展|無料|開催中|開催予定|展覧会|特集展示)\s*/g, ' '),
    )
    if (!usableTitle(display)) continue
    found.push(
      makeEvent({
        source,
        type,
        title: display,
        start: range.start,
        end: range.end,
        url: page.url,
      }),
    )
  }
  return found
}

function festivalEvents(pages, source, type, today) {
  const found = []
  for (const page of pages) {
    if (page.error) continue
    const text = normalizeDates(htmlToText(page.html))
    if (source.titleMustInclude && !source.titleMustInclude.some((token) => text.includes(token))) continue
    const year = yearFromPage(text, Number(today.slice(0, 4)))
    const ranges = [...extractRanges(text), ...extractMonthDayRanges(text, year)].filter((range) => range.end >= today)
    if (!ranges.length) continue
    const clusters = []
    for (const range of ranges.sort((a, b) => a.start.localeCompare(b.start))) {
      const current = clusters[clusters.length - 1]
      const gap = current ? (Date.parse(range.start) - Date.parse(current.end)) / 86400000 : 99
      if (current && gap <= 12) {
        if (range.end > current.end) current.end = range.end
      } else {
        clusters.push({ start: range.start, end: range.end })
      }
    }
    for (const cluster of clusters) {
      const spanDays = (Date.parse(cluster.end) - Date.parse(cluster.start)) / 86400000
      if (spanDays > 45) continue
      const title = type === 'fashion' ? `${source.name} ${cluster.start.slice(0, 7)}` : source.name
      found.push(
        makeEvent({
          source,
          type,
          title,
          start: cluster.start,
          end: cluster.end,
          url: page.url,
          venue: source.venue,
        }),
      )
    }
  }
  return found
}

function motEvents(page, source) {
  const rows = JSON.parse(page.html)
  return rows
    .filter((row) => row?.title && row.start && row.end && !/シンポジウム|フェス/.test(row.title))
    .map((row) =>
      makeEvent({
        source,
        type: 'art',
        title: cleanTitle(row.title),
        start: compactYmd(row.start),
        end: compactYmd(row.end),
        url: row.permalink ? new URL(row.permalink, 'https://www.mot-art-museum.jp').href : page.url,
      }),
    )
    .filter((event) => event.start && event.end && usableTitle(event.title))
}

function tnmEvents(page, source) {
  const rows = JSON.parse(page.html.replace(/^\uFEFF/, ''))
  return rows
    .filter((row) => source.keepIf?.some((token) => `${row.category} ${row.title}`.includes(token)))
    .map((row) =>
      makeEvent({
        source,
        type: 'art',
        title: cleanTitle(row.title),
        start: slashYmd(row.date_start),
        end: slashYmd(row.date_end),
        url: row.link ? new URL(row.link, 'https://www.tnm.jp').href : 'https://www.tnm.jp/',
        venue: row.room ? `東京国立博物館 ${row.room}` : source.name,
      }),
    )
    .filter((event) => event.start && event.end && usableTitle(event.title))
}

function detectCity(text) {
  const local = text.slice(0, 160)
  if (OTHER_CITY.test(local) && !/東京|京都|横浜|神奈川|千葉|TOKYO|KYOTO|Tokyo|Kyoto/.test(local)) return null
  if (KYOTO_HINTS.some((hint) => local.includes(hint))) return 'kyoto'
  if (TOKYO_HINTS.some((hint) => local.includes(hint))) return 'tokyo'
  return null
}

function venueFromBlock(block, city) {
  const labeled = block.match(/(?:会場|PLACE|Venue)\s*[:：]\s*([^<\n]{2,40})/i)
  if (labeled) {
    return flatten(labeled[1])
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s*(?:OPEN|START|時間|チケット).*$/i, '')
      .slice(0, 40)
  }
  const hints = city === 'kyoto' ? KYOTO_HINTS : TOKYO_HINTS
  for (const hint of hints) {
    const at = block.indexOf(hint)
    if (at >= 0) return flatten(block.slice(Math.max(0, at - 6), at + hint.length + 16)).slice(0, 40)
  }
  return city === 'kyoto' ? '京都' : '東京'
}

function musicTitle(artist, block) {
  const lines = block
    .split('\n')
    .map((line) => cleanTitle(line))
    .filter((line) => usableTitle(line) && !TICKET_CONTEXT.test(line) && !/^(会場|PLACE|DATE|OPEN|START|出演日)/i.test(line))
  const picked = lines.find((line) => !line.includes(artist.name)) || lines[0] || artist.name
  return picked.includes(artist.name) ? picked.slice(0, 90) : `${artist.name} ${picked}`.slice(0, 90)
}

function cutPastSection(text) {
  const markers = ['\nPAST\n', ' PAST ', '過去のライブ', 'これまでのライブ', '過去の公演']
  let cut = text.length
  for (const marker of markers) {
    const at = text.indexOf(marker)
    if (at > 80 && at < cut) cut = at
  }
  return text.slice(0, cut)
}

function yearDates(text) {
  const dates = []
  const re = /(20\d{2})[./年](\d{1,2})[./月](\d{1,2})日?/g
  let match
  while ((match = re.exec(text))) {
    const iso = isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
    if (iso) dates.push({ iso, index: match.index, length: match[0].length })
  }
  return dates
}

function tourStops(text) {
  const stops = []
  const yearVenue = /(20\d{2})\s+([^\d\n]{2,36}?)\s+(\d{1,2})\.(\d{1,2})\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/gi
  let match
  const anchors = []
  while ((match = yearVenue.exec(text))) {
    anchors.push({
      year: Number(match[1]),
      venue: flatten(match[2]),
      index: match.index,
      month: Number(match[3]),
      day: Number(match[4]),
    })
  }
  for (let i = 0; i < anchors.length; i += 1) {
    const anchor = anchors[i]
    const end = i + 1 < anchors.length ? anchors[i + 1].index : Math.min(text.length, anchor.index + 1400)
    const block = text.slice(anchor.index, end)
    const dateRe = /(\d{1,2})\.(\d{1,2})\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/gi
    let dateMatch
    let first = true
    let venue = anchor.venue
    let cursor = 0
    while ((dateMatch = dateRe.exec(block))) {
      const between = block.slice(cursor, dateMatch.index)
      const tail = flatten(between.replace(/https?:\/\/\S+/g, ' ').replace(/OPEN\s+\d{1,2}:\d{2}\s+START\s+\d{1,2}:\d{2}/gi, ' '))
      const venueMatch = tail.match(/((?:北海道|東京|大阪|神奈川|千葉|GLION|[^\s]{2,})[^\d]{0,28}(?:アリーナ|ホール|体育館|メッセ|ドーム|競技場|会館|スタジアム|センター|ARENA|HALL|DOME|きたえーる)[^\d]{0,12})\s*$/i)
      if (!first && venueMatch) venue = flatten(venueMatch[1]).slice(-40)
      const month = first ? anchor.month : Number(dateMatch[1])
      const day = first ? anchor.day : Number(dateMatch[2])
      first = false
      cursor = dateMatch.index + dateMatch[0].length
      const iso = isoDate(anchor.year, month, day)
      const city = detectCity(venue)
      if (!iso || !city) continue
      stops.push({ iso, city, venue, titleHint: venue })
    }
  }
  return stops
}

function musicEventsFromPages(pages, artist) {
  const found = []
  for (const page of pages) {
    if (page.error) continue
    const raw = cutPastSection(htmlToText(page.html))
    const text = normalizeDates(raw)
    for (const stop of tourStops(text)) {
      found.push(
        makeEvent({
          source: { id: artist.id, name: artist.name, city: stop.city },
          type: 'music',
          title: artist.name,
          start: stop.iso,
          end: stop.iso,
          url: page.url,
          venue: stop.venue,
          city: stop.city,
          artists: [artist.id],
        }),
      )
    }
    const dates = yearDates(text)
    for (let i = 0; i < dates.length; i += 1) {
      const date = dates[i]
      const before = text.slice(Math.max(0, date.index - 24), date.index)
      if (TICKET_CONTEXT.test(before)) continue
      const next = dates[i + 1]?.index ?? Math.min(text.length, date.index + 280)
      const block = text.slice(date.index, next)
      if (TICKET_CONTEXT.test(block.slice(0, 40)) && !/会場|PLACE|出演日/.test(block)) continue
      const city = detectCity(block)
      if (!city) continue
      if (!/会場|PLACE|OPEN|START|出演日|公演|Zepp|アリーナ|ホール|LIQUIDROOM|WWW|東京|京都|横浜/.test(block)) continue
      if (/リーグ戦|B\.LEAGUE|コルセアーズ/.test(block)) continue
      const title = musicTitle(artist, block)
      if (!usableTitle(title) && title !== artist.name) continue
      found.push(
        makeEvent({
          source: { id: artist.id, name: artist.name, city },
          type: 'music',
          title: artist.name,
          start: date.iso,
          end: date.iso,
          url: page.url,
          venue: venueFromBlock(block, city),
          city,
          artists: [artist.id],
        }),
      )
    }
  }
  return found
}

function dedupe(events) {
  const seen = new Set()
  const out = []
  for (const event of events) {
    event.title = cleanTitle(event.title)
    event.venue = flatten(String(event.venue || ''))
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s*(?:OPEN|START|<チケット>|チケット|出演日).*$/i, '')
      .replace(/^.*?(幕張メッセ|ぴあアリーナMM|Zepp\s*\S+|LIQUIDROOM|Shibuya WWW|WWW|国立代々木競技場[^ ]*|Kアリーナ横浜|ららアリーナ 東京ベイ)/, '$1')
      .replace(/^(?:hu|ing…”』|tour|UE|AREA)\s*/i, '')
      .slice(0, 42)
    if (event.title.endsWith(' B')) event.title = event.title.slice(0, -2)
    if (!usableTitle(event.title) && event.type !== 'music') continue
    const key = `${event.type}|${event.city}|${event.start}|${event.end}|${event.artists?.[0] || ''}|${event.title}`
    if (seen.has(key)) continue
    const duplicate = out.find(
      (item) =>
        item.source === event.source &&
        item.start === event.start &&
        item.end === event.end &&
        (item.title.includes(event.title) || event.title.includes(item.title)),
    )
    if (duplicate) {
      if (event.title.length < duplicate.title.length) duplicate.title = event.title
      continue
    }
    seen.add(key)
    out.push(event)
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'ja'))
}

async function collectFromUrls(urls) {
  const pages = []
  for (const url of urls) {
    try {
      pages.push(await fetchText(url))
    } catch (error) {
      pages.push({ url, error: String(error.message || error) })
    }
    await sleep(FETCH_GAP_MS)
  }
  return pages
}

function eventsFromPages(pages, source, type, today) {
  if (source.parser === 'festival') return festivalEvents(pages, source, type, today)
  const found = []
  for (const page of pages) {
    if (page.error) continue
    try {
      if (source.parser === 'mot-json') found.push(...motEvents(page, source))
      else if (source.parser === 'tnm-json') found.push(...tnmEvents(page, source))
      else found.push(...eventsFromHtml(page, source, type))
    } catch (error) {
      page.error = String(error.message || error)
    }
  }
  return found
}

async function main() {
  const today = todayJst()
  const horizon = addMonthsIso(today, HORIZON_MONTHS)
  const sources = JSON.parse(await readFile(SOURCES_PATH, 'utf8'))
  let previous = []
  try {
    previous = JSON.parse(await readFile(EVENTS_PATH, 'utf8'))
  } catch {
    previous = []
  }

  const status = {
    updatedAt: new Date().toISOString(),
    today,
    sources: [],
    counts: {},
  }
  const collected = []

  for (const type of ['art', 'fashion', 'film']) {
    for (const source of sources[type] || []) {
      const urls = [...(source.urls || [])]
      if (source.urlTemplate) {
        const year = Number(today.slice(0, 4))
        urls.push(source.urlTemplate.replace('{year}', String(year)))
        urls.push(source.urlTemplate.replace('{year}', String(year + 1)))
      }
      const pages = await collectFromUrls(urls)
      const ok = pages.filter((page) => !page.error)
      const events = eventsFromPages(pages, source, type, today).filter((event) => keepEvent(event, today, horizon))
      status.sources.push({
        id: source.id,
        type,
        ok: ok.length,
        failed: pages.filter((page) => page.error).map((page) => page.error),
        events: events.length,
      })
      if (events.length) collected.push(...events)
      else if (!ok.length) {
        collected.push(...previous.filter((event) => event.source === source.id && event.end >= today))
      }
    }
  }

  for (const artist of sources.music || []) {
    const pages = await collectFromUrls(artist.urls || [])
    const ok = pages.filter((page) => !page.error)
    const events = dedupe(musicEventsFromPages(pages, artist))
      .filter((event) => keepEvent(event, today, horizon))
      .slice(0, 24)
    status.sources.push({
      id: artist.id,
      type: 'music',
      ok: ok.length,
      failed: pages.filter((page) => page.error).map((page) => page.error),
      events: events.length,
    })
    if (events.length) collected.push(...events)
    else if (!ok.length) {
      collected.push(
        ...previous.filter((event) => event.type === 'music' && (event.artists || []).includes(artist.id) && event.end >= today),
      )
    }
  }

  const events = dedupe(collected).filter((event) => keepEvent(event, today, horizon))
  status.counts = {
    total: events.length,
    music: events.filter((event) => event.type === 'music').length,
    art: events.filter((event) => event.type === 'art').length,
    fashion: events.filter((event) => event.type === 'fashion').length,
    film: events.filter((event) => event.type === 'film').length,
  }

  await writeFile(EVENTS_PATH, `${JSON.stringify(events, null, 2)}\n`)
  await writeFile(STATUS_PATH, `${JSON.stringify(status, null, 2)}\n`)
  console.log(JSON.stringify(status.counts))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
