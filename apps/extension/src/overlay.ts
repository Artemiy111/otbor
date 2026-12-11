import { defaultHhAccountColor, hhAccountInitials, type EmployerLookupItem, type VacancyLookupItem } from "@otbor/contract"
import { experienceText } from "@/experience.ts"
import type { Settings } from "@/messages.ts"

/**
 * Nothing floats over hh.ru. Everything is inserted into hh's own layout by
 * cloning its elements (tags in search cards, "term: value" rows on the
 * vacancy page), so the styling follows hh even when its hashed class names
 * change. Every node we add carries `data-otbor` and is replaced, never
 * duplicated, on the next paint.
 */
const MARK = "data-otbor"
const DONE = "data-otbor-done"

type Tone = "good" | "bad" | "warn" | "muted"

const TONE_COLOR: Record<Tone, string> = {
  good: "#1a8f4d",
  bad: "#d63a3a",
  warn: "#b26a00",
  muted: "#6b7280"
}
const TONE_BG: Record<Tone, string> = {
  good: "rgba(26,143,77,.12)",
  bad: "rgba(214,58,58,.12)",
  warn: "rgba(178,106,0,.14)",
  muted: "rgba(107,114,128,.14)"
}

const VERDICT: Record<string, { readonly text: string; readonly tone: Tone }> = {
  apply: { text: "откликаться", tone: "good" },
  draft: { text: "черновик", tone: "warn" },
  skip: { text: "пропустить", tone: "bad" }
}

const STATE: Record<string, string> = {
  draft: "черновик",
  preparing: "готовится",
  queued: "в очереди",
  submitting: "отправляется",
  submitted: "отправлен",
  skipped: "пропущен",
  needs_human: "нужен человек",
  failed: "ошибка"
}

interface Fact {
  readonly label: string
  readonly value: string
  readonly tone: Tone
}

/** Facts worth showing; the search card uses them as tags, the vacancy page as rows. */
export const factsFor = (item: VacancyLookupItem): ReadonlyArray<Fact> => {
  const { vacancy, decision } = item
  const facts: Array<Fact> = []

  if (decision !== null) {
    const verdict = VERDICT[decision.verdict] ?? { text: decision.verdict, tone: "muted" as Tone }
    facts.push({ label: "Решение", value: `${verdict.text}, fit ${decision.fit}`, tone: verdict.tone })
    const blocked = decision.reasons.find((r) => r.code.startsWith("blocked_"))
    if (blocked !== undefined) {
      facts.push({ label: "Причина отказа", value: blocked.code.replace("blocked_", ""), tone: "bad" })
    }
  }
  const experience = experienceText(vacancy)
  if (experience !== null) facts.push({ label: "Опыт", value: experience, tone: "muted" })

  if (vacancy.letterRequired === true) facts.push({ label: "Сопроводительное", value: "обязательно", tone: "warn" })

  if (vacancy.hasTest === true) {
    facts.push({
      label: "Тест",
      value: vacancy.testRequired === true ? "есть, обязательный" : "есть",
      tone: vacancy.testRequired === true ? "bad" : "warn"
    })
  } else if (vacancy.hasTest === false) {
    facts.push({ label: "Тест", value: "нет", tone: "muted" })
  }

  if (vacancy.blacklisted) {
    facts.push({ label: "Чёрный список", value: vacancy.blacklistLayers.join(", ") || "да", tone: "bad" })
  }
  if (vacancy.analysisRole != null) facts.push({ label: "Роль", value: vacancy.analysisRole, tone: "muted" })
  if (vacancy.employerRating != null) {
    facts.push({ label: "Рейтинг компании", value: String(vacancy.employerRating), tone: "muted" })
  }
  return facts
}

/* ----------------------------- response status ----------------------------- */

interface Status {
  readonly text: string
  readonly color: string
  /** Not sent yet: drawn as a dashed ring instead of a filled bubble. */
  readonly pending: boolean
}

/** hh's negotiation state wins over ours: it is what the employer did. */
const HH_STATUS: Record<string, Omit<Status, "pending">> = {
  RESPONSE: { text: "отправлен", color: "#8a94a6" },
  NOT_VIEWED: { text: "не просмотрен", color: "#8a94a6" },
  VIEWED: { text: "просмотрен", color: "#2f7de1" },
  INVITATION: { text: "приглашение", color: "#1a8f4d" },
  INTERVIEW: { text: "приглашение", color: "#1a8f4d" },
  OFFER: { text: "оффер", color: "#0d6b36" },
  DISCARD: { text: "отказ", color: "#d63a3a" },
  DISCARD_BY_APPLICANT: { text: "вы отказались", color: "#6b7280" },
  DISCARD_AFTER_INTERVIEW: { text: "отказ после собеседования", color: "#d63a3a" },
  HIDDEN: { text: "скрыт", color: "#6b7280" }
}

type LookupApplication = VacancyLookupItem["applications"][number]

const statusOf = (a: LookupApplication): Status => {
  const hh = a.hhStatus === null ? undefined : HH_STATUS[a.hhStatus]
  if (hh !== undefined) return { ...hh, pending: false }
  if (a.hhStatus !== null) return { text: a.hhStatus.toLowerCase(), color: "#6b7280", pending: false }
  switch (a.state) {
    case "submitted":
      return { text: "отправлен", color: "#8a94a6", pending: false }
    case "failed":
      return { text: "ошибка отправки", color: "#d63a3a", pending: true }
    case "skipped":
      return { text: "пропущен", color: "#b8bec9", pending: true }
    default:
      return { text: STATE[a.state] ?? a.state, color: "#b26a00", pending: true }
  }
}

/** What the employer decided, as a mark on the resume code: the part worth seeing without hovering. */
const GLYPH: Record<string, string> = {
  INVITATION: "✓",
  INTERVIEW: "✓",
  OFFER: "★",
  DISCARD: "✕",
  DISCARD_AFTER_INTERVIEW: "✕"
}

interface AccountResponses {
  readonly id: string
  readonly name: string
  readonly color: string
  /** The newest application per resume of this account. */
  readonly responses: ReadonlyArray<LookupApplication>
}

/** Applications grouped by account (in the server's order), one per resume. */
const byAccount = (applications: ReadonlyArray<LookupApplication>): ReadonlyArray<AccountResponses> => {
  const groups = new Map<string, { name: string; color: string; responses: Map<string, LookupApplication> }>()
  for (const a of applications) {
    let group = groups.get(a.hhAccountId)
    if (group === undefined) {
      group = {
        name: a.hhAccountName ?? a.hhAccountId.slice(0, 8),
        color: a.hhAccountColor ?? defaultHhAccountColor(a.hhAccountId),
        responses: new Map()
      }
      groups.set(a.hhAccountId, group)
    }
    const key = a.resumeId ?? ""
    if (!group.responses.has(key)) group.responses.set(key, a)
  }
  return [...groups].map(([id, g]) => ({ id, name: g.name, color: g.color, responses: [...g.responses.values()] }))
}

const el = (tag: string, css: string, text?: string): HTMLElement => {
  const node = document.createElement(tag)
  node.style.cssText = css
  if (text !== undefined) node.textContent = text
  return node
}

/** The resume code bubble, painted by the response status: filled once sent, a ring while not. */
const resumeBubble = (a: LookupApplication, size: number): HTMLElement => {
  const status = statusOf(a)
  const glyph = a.hhStatus === null ? "" : (GLYPH[a.hhStatus] ?? "")
  const bubble = el(
    "span",
    [
      "display:inline-flex",
      "align-items:center",
      "justify-content:center",
      "gap:1px",
      "box-sizing:border-box",
      `height:${size}px`,
      `min-width:${size}px`,
      "padding:0 5px",
      "border-radius:999px",
      `font:700 ${Math.round(size * 0.6)}px/1 system-ui,sans-serif`,
      status.pending
        ? `background:#fff;color:${status.color};border:1.5px dashed ${status.color}`
        : `background:${status.color};color:#fff`
    ].join(";"),
    `${a.resumeCode ?? "?"}${glyph}`
  )
  bubble.title = `${a.resumeTitle ?? "резюме неизвестно"}: ${status.text}`
  return bubble
}

/**
 * The web app's account chip, ported: a coloured circle with initials that
 * continues into a capsule of resume codes, each coloured by its response.
 */
const accountChip = (group: AccountResponses, size = 24): HTMLElement => {
  const chip = el(
    "span",
    `display:inline-flex;align-items:center;gap:3px;height:${size}px;padding-right:3px;border-radius:999px;background:${group.color}2e;cursor:help;vertical-align:middle`
  )
  chip.setAttribute(MARK, "")
  const circle = el(
    "span",
    [
      "display:inline-flex",
      "align-items:center",
      "justify-content:center",
      "flex:none",
      `width:${size}px`,
      `height:${size}px`,
      "border-radius:50%",
      `background:${group.color}`,
      "color:#fff",
      `font:700 ${Math.round(size * 0.42)}px/1 system-ui,sans-serif`,
      "letter-spacing:.02em"
    ].join(";"),
    hhAccountInitials(group.name)
  )
  chip.append(circle)
  for (const a of group.responses) chip.append(resumeBubble(a, size - 6))
  chip.title = [group.name, ...group.responses.map((a) => `${a.resumeTitle ?? "резюме неизвестно"} — ${statusOf(a).text}`)].join("\n")
  return chip
}

/* ----------------------------- company link ----------------------------- */

/** Ссылка на компанию внутри otbor, вставляется сразу после названия компании на hh. */
const companyLink = (webUrl: string, employerId: string): HTMLElement => {
  const link = document.createElement("a")
  link.href = `${webUrl}/companies/${encodeURIComponent(employerId)}`
  link.target = "_blank"
  link.rel = "noreferrer"
  link.textContent = "otbor ↗"
  link.title = "Открыть компанию в otbor"
  link.setAttribute(MARK, "")
  link.style.cssText =
    "margin-left:8px;font:600 12px/1 system-ui,sans-serif;color:#6b7280;text-decoration:none;border:1px solid currentColor;border-radius:999px;padding:2px 7px;white-space:nowrap;vertical-align:middle"
  // Клик не должен уходить в карточку или ссылку hh, внутри которой может лежать название.
  link.addEventListener("click", (event) => event.stopPropagation())
  return link
}

/** Внешний id работодателя из ссылки hh на его страницу. */
const employerExternalIdOf = (host: Element): string | null =>
  /\/employer\/(\d+)/.exec(host.getAttribute("href") ?? host.querySelector("a")?.getAttribute("href") ?? "")?.[1] ??
  null

/**
 * Кружки аккаунтов, которыми оператор уже откликался в компанию. Это не
 * кружки конкретной вакансии: они живут возле названия компании и остаются,
 * даже если у открытой вакансии откликов ещё нет.
 */
const companyCircles = (employer: EmployerLookupItem): HTMLElement => {
  const size = 20
  const wrap = el("span", `display:inline-flex;align-items:center;gap:3px;margin-left:8px;vertical-align:middle`)
  wrap.setAttribute(MARK, "")
  wrap.title = "Отклики в эту компанию"
  for (const account of employer.accounts) {
    const name = account.hhAccountName ?? account.hhAccountId.slice(0, 8)
    const color = account.hhAccountColor ?? defaultHhAccountColor(account.hhAccountId)
    const status = account.lastHhStatus === null
      ? null
      : (HH_STATUS[account.lastHhStatus]?.text ?? account.lastHhStatus)
    const circle = el(
      "span",
      [
        "display:inline-flex",
        "align-items:center",
        "justify-content:center",
        `width:${size}px`,
        `height:${size}px`,
        "box-sizing:border-box",
        "border-radius:50%",
        `background:${color}`,
        "color:#fff",
        `font:700 ${Math.round(size * 0.42)}px/1 system-ui,sans-serif`,
        "letter-spacing:.02em",
        "box-shadow:0 0 0 2px #fff"
      ].join(";"),
      hhAccountInitials(name)
    )
    circle.title = [
      `${name}: откликался в эту компанию`,
      `Вакансий с откликом: ${account.vacancies}`,
      ...(status === null ? [] : [`Последний статус: ${status}`])
    ].join("\n")
    wrap.append(circle)
  }
  return wrap
}

/**
 * Вставляет кружки истории компании и ссылку в otbor после названия компании.
 * Работает и без записи вакансии в базе: внешний id берётся из ссылки hh.
 */
const insertCompanyMarks = (
  scope: ParentNode,
  employerAccounts: ReadonlyMap<string, EmployerLookupItem>,
  webUrl: string,
  employerId?: string | null
): void => {
  const name = scope.querySelector(
    "[data-qa='vacancy-company-name'], [data-qa='vacancy-serp__vacancy-employer'], [data-qa='vacancy-serp__vacancy-employer-text']"
  )
  if (name === null) return
  // Если название обёрнуто в ссылку, ставим наше после обёртки, а не внутрь чужой ссылки.
  const host = name.closest("a") ?? name
  const externalId = employerExternalIdOf(host) ?? /^\/employer\/(\d+)/.exec(location.pathname)?.[1] ?? null
  const employer = externalId === null ? undefined : employerAccounts.get(externalId)
  const circles = employer === undefined || employer.accounts.length === 0 ? null : companyCircles(employer)
  if (circles !== null) host.after(circles)
  if (employerId != null) (circles ?? host).after(companyLink(webUrl, employerId))
}

/* ------------------------------ search cards ------------------------------ */

/** Код опыта, который hh уже показал в карточке, например `moreThan6`. */
const HH_EXPERIENCE_QA = "vacancy-serp__vacancy-work-experience-"

const hhExperienceOf = (card: Element): string | null => {
  const qa = card.querySelector(`[data-qa^='${HH_EXPERIENCE_QA}']`)?.getAttribute("data-qa")
  return qa === null || qa === undefined ? null : qa.slice(HH_EXPERIENCE_QA.length) || null
}

/** Tags shown on a search card: compact, and only the ones that help choosing. */
const cardTags = (
  item: VacancyLookupItem,
  hhExperience: string | null
): ReadonlyArray<{ readonly text: string; readonly tone: Tone }> => {
  const { vacancy, decision } = item
  const tags: Array<{ text: string; tone: Tone }> = []
  if (vacancy.blacklisted) tags.push({ text: "Чёрный список", tone: "bad" })
  // Опыт hh уже показал сам: добавляем только то, что текст вакансии говорит сверх этого.
  const experience = experienceText({ ...vacancy, experienceCode: hhExperience ?? vacancy.experienceCode })
  if (experience !== null) tags.push({ text: `Опыт: ${experience}`, tone: "muted" })
  if (decision !== null) {
    const verdict = VERDICT[decision.verdict] ?? { text: decision.verdict, tone: "muted" as Tone }
    tags.push({ text: `fit ${decision.fit} · ${verdict.text}`, tone: verdict.tone })
  }
  if (vacancy.letterRequired === true) tags.push({ text: "Письмо обязательно", tone: "warn" })
  if (vacancy.hasTest === true) {
    tags.push({ text: vacancy.testRequired === true ? "Тест обязателен" : "Есть тест", tone: vacancy.testRequired === true ? "bad" : "warn" })
  }
  return tags
}

const makeTag = (template: Element | null, text: string, tone: Tone): HTMLElement => {
  let tag: HTMLElement
  if (template !== null) {
    // hh's own tag: same classes, same size, same label markup.
    tag = template.cloneNode(true) as HTMLElement
    const label = tag.querySelector("[class*='magritte-tag__label']") ?? tag
    label.replaceChildren(document.createTextNode(text))
  } else {
    tag = document.createElement("span")
    tag.textContent = text
    tag.style.cssText = "display:inline-block;padding:4px 10px;border-radius:12px;font:14px/20px system-ui,sans-serif"
  }
  tag.setAttribute(MARK, "")
  // Наш клон не должен выглядеть для hh и для нас как его собственный тег.
  tag.removeAttribute("data-qa")
  tag.querySelectorAll("[data-qa]").forEach((node) => node.removeAttribute("data-qa"))
  tag.style.background = TONE_BG[tone]
  tag.style.color = TONE_COLOR[tone]
  for (const inner of tag.querySelectorAll<HTMLElement>("*")) inner.style.color = TONE_COLOR[tone]
  return tag
}

/** Our row of hh-style tags, set apart from hh's own tags right under them. */
const paintCard = (
  card: Element,
  item: VacancyLookupItem | undefined,
  template: Element | null,
  webUrl: string,
  employerAccounts: ReadonlyMap<string, EmployerLookupItem>
): void => {
  card.querySelectorAll(`[${MARK}]`).forEach((node) => node.remove())
  card.setAttribute(DONE, "")
  insertCompanyMarks(card, employerAccounts, webUrl, item?.vacancy.employerId)
  if (item === undefined) return
  const tags = cardTags(item, hhExperienceOf(card))
  const accounts = byAccount(item.applications)
  if (tags.length === 0 && accounts.length === 0) return

  const row = document.createElement("div")
  row.setAttribute(MARK, "")
  row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0"

  const own = template ?? card.querySelector("[class*='magritte-tag']:not([data-otbor])")
  for (const group of accounts) row.append(accountChip(group))
  for (const tag of tags) row.append(makeTag(own, tag.text, tag.tone))

  const hhTags = card.querySelector("[class*='compensation-labels']")
  if (hhTags !== null) {
    hhTags.after(row)
    return
  }
  const anchor = card.querySelector("[class*='info-section']") ?? card.querySelector("[data-qa='serp-item__title']")?.closest("span")
  anchor?.before(row)
}

export const paintCards = (
  items: ReadonlyMap<string, VacancyLookupItem>,
  webUrl: string,
  employerAccounts: ReadonlyMap<string, EmployerLookupItem> = new Map()
): void => {
  const template = document.querySelector("[class*='magritte-tag']:not([data-otbor])")
  for (const card of document.querySelectorAll("[data-qa='vacancy-serp__vacancy']")) {
    const id = /\/vacancy\/(\d+)/.exec(
      card.querySelector("a[data-qa='serp-item__title']")?.getAttribute("href") ?? ""
    )?.[1]
    paintCard(card, id === undefined ? undefined : items.get(id), template, webUrl, employerAccounts)
  }
}

/** True when a card exists that was rendered (or re-rendered by hh) since our last paint. */
export const hasUnpaintedCards = (): boolean =>
  document.querySelector(`[data-qa='vacancy-serp__vacancy']:not([${DONE}])`) !== null

/* ------------------------------ vacancy page ------------------------------ */

export interface PanelState {
  readonly status: "loading" | "ok" | "offline" | "error"
  readonly item?: VacancyLookupItem
  readonly message?: string
  readonly saved?: "inserted" | "updated" | "skipped"
}

/** hh's "Опыт работы: …" rows are `div > dl > dt + dd`; one is cloned per fact. */
const rowTemplate = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(
    "[data-qa='work-formats-text']:has(dl), [data-qa='work-experience-text']:has(dl), [data-qa='work-schedule-by-days-text']:has(dl)"
  )

const makeRow = (
  template: HTMLElement | null,
  label: string,
  value: string | Node,
  tone: Tone,
  href?: string
): HTMLElement => {
  let row: HTMLElement
  let dt: HTMLElement
  let dd: HTMLElement
  if (template !== null) {
    row = template.cloneNode(true) as HTMLElement
    row.removeAttribute("data-qa")
    // Some of hh's sizing hangs off the original data-qa; copy the result instead.
    const computed = getComputedStyle(template)
    row.style.fontSize = computed.fontSize
    row.style.lineHeight = computed.lineHeight
    dt = row.querySelector("dt") as HTMLElement
    dd = row.querySelector("dd") as HTMLElement
  } else {
    row = document.createElement("div")
    dt = document.createElement("span")
    dd = document.createElement("span")
    dt.style.marginRight = "6px"
    row.append(dt, dd)
  }
  dt.replaceChildren(document.createTextNode(`${label}: `))
  dd.replaceChildren()
  if (typeof value !== "string") {
    dd.append(value)
  } else if (href === undefined) {
    dd.textContent = value
  } else {
    const link = document.createElement("a")
    link.href = href
    link.target = "_blank"
    link.rel = "noreferrer"
    link.textContent = value
    link.style.color = "inherit"
    link.style.textDecoration = "underline"
    dd.append(link)
  }
  dd.style.color = TONE_COLOR[tone]
  dd.style.fontWeight = tone === "muted" ? "" : "600"
  row.setAttribute(MARK, "")
  return row
}

/** One block per account: its chip, then its name and a "резюме — статус" line per resume. */
const responseList = (accounts: ReadonlyArray<AccountResponses>): HTMLElement => {
  const list = el("span", "display:inline-flex;flex-direction:column;gap:8px;vertical-align:top")
  for (const group of accounts) {
    const block = el("span", "display:inline-flex;align-items:flex-start;gap:8px")
    const lines = el("span", "display:inline-flex;flex-direction:column")
    lines.append(el("span", "font-weight:600", group.name))
    for (const a of group.responses) {
      const status = statusOf(a)
      const line = el("span", "")
      line.append(
        document.createTextNode(`${a.resumeTitle ?? "резюме неизвестно"} — `),
        el("b", `color:${status.color}`, status.text)
      )
      lines.append(line)
    }
    block.append(accountChip(group, 22), lines)
    list.append(block)
  }
  return list
}

let syncHandler: (() => void) | null = null

/** The page controller's "sync this vacancy now"; the button on the vacancy page calls it. */
export const onVacancySync = (handler: () => void): void => {
  syncHandler = handler
}

const syncButton = (): HTMLElement => {
  const button = document.createElement("button")
  button.type = "button"
  button.textContent = "Синхронизировать вакансию"
  button.setAttribute(
    "style",
    "cursor:pointer;border:1px solid currentColor;border-radius:8px;padding:2px 10px;background:transparent;color:inherit;font:inherit"
  )
  button.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    syncHandler?.()
  })
  return button
}

export const renderVacancy = (
  state: PanelState,
  settings: Settings,
  employerAccounts: ReadonlyMap<string, EmployerLookupItem> = new Map()
): void => {
  document.querySelectorAll(`[${MARK}]`).forEach((node) => node.remove())
  const template = rowTemplate()
  const anchor =
    document.querySelector("[data-qa='work-formats-text']") ??
    document.querySelector("[data-qa='common-employment-text']") ??
    document.querySelector("[data-qa='work-experience-text']")
  const fallbackHost = document.querySelector("[data-qa='vacancy-title']")?.parentElement ?? null
  const rows: Array<HTMLElement> = []

  insertCompanyMarks(document, employerAccounts, settings.webUrl, state.item?.vacancy.employerId)

  if (state.status === "loading") {
    rows.push(makeRow(template, "otbor", "сохраняю…", "muted"))
  } else if (state.status === "offline") {
    rows.push(makeRow(template, "otbor", "сервер недоступен (otbor up)", "bad"))
  } else if (state.status === "error") {
    rows.push(makeRow(template, "otbor", state.message ?? "ошибка", "bad"))
  } else if (state.item !== undefined) {
    const href = `${settings.webUrl}/vacancies/${state.item.vacancy.id}`
    rows.push(makeRow(template, "otbor", state.saved === "inserted" ? "сохранено, открыть" : "в базе, открыть", "muted", href))
    for (const fact of factsFor(state.item)) rows.push(makeRow(template, fact.label, fact.value, fact.tone))
    const accounts = byAccount(state.item.applications)
    if (accounts.length > 0) rows.push(makeRow(template, "Отклики", responseList(accounts), "muted"))
  } else {
    rows.push(makeRow(template, "otbor", "вакансии нет в базе", "muted"))
  }
  if (state.status !== "loading") rows.push(makeRow(template, "otbor", syncButton(), "muted"))

  if (anchor !== null) anchor.after(...rows)
  else fallbackHost?.append(...rows)
}

/** True when our rows were wiped by hh re-rendering the page. */
export const vacancyRowsMissing = (): boolean => document.querySelector(`[${MARK}]`) === null
