import type { EmployerLookupItem, VacancyDraft, VacancyLookupItem } from "@otbor/contract"
import type { CaptureReply, Request, Settings } from "@/messages.ts"
import { hasUnpaintedCards, paintCards } from "@/overlay.ts"
import { employerExternalIdOf } from "@/page.ts"

export const cardIds = (): string[] => [...new Set(Array.from(
  document.querySelectorAll("[data-qa='vacancy-serp__vacancy'] a[data-qa='serp-item__title']"),
  (link) => /\/vacancy\/(\d+)/.exec(link.getAttribute("href") ?? "")?.[1]
).filter((id): id is string => id !== undefined))]

/** Общая загрузка и повторная отрисовка карточек поиска и компании. */
export const createCardController = (
  send: <T>(request: Request) => Promise<T>,
  employers: (ids: ReadonlyArray<string | null | undefined>) => Promise<ReadonlyMap<string, EmployerLookupItem>>
) => {
  let items = new Map<string, VacancyLookupItem>()
  let accounts: ReadonlyMap<string, EmployerLookupItem> = new Map()
  let loaded = new Set<string>()
  let busy = false
  let generation = 0

  const reset = () => {
    generation++
    items = new Map()
    accounts = new Map()
    loaded = new Set()
  }

  const update = async (settings: Settings, drafts: ReadonlyArray<VacancyDraft> = []) => {
    if (busy) return
    busy = true
    const currentGeneration = generation
    try {
      const ids = [...new Set([...cardIds(), ...drafts.map((draft) => draft.externalId)])]
      const pending = ids.filter((id) => !loaded.has(id))
      if (pending.length === 0) {
        if (hasUnpaintedCards()) paintCards(items, settings.webUrl, accounts)
        return
      }
      const pendingSet = new Set(pending)
      const capture = settings.autoCapture ? drafts.filter((draft) => pendingSet.has(draft.externalId)) : []
      const captured = capture.length > 0
        ? (await send<CaptureReply>({ type: "capture", drafts: capture, evaluate: false })).items
        : []
      const capturedIds = new Set(capture.map((draft) => draft.externalId))
      const missing = pending.filter((id) => !capturedIds.has(id))
      const found = missing.length > 0
        ? await send<ReadonlyArray<VacancyLookupItem>>({ type: "lookup", externalIds: missing })
        : []
      accounts = await employers([
        ...drafts.map((draft) => draft.employer?.externalId),
        ...Array.from(document.querySelectorAll("[data-qa='vacancy-serp__vacancy']"), (card) => employerExternalIdOf(card)),
        /^\/employer\/(\d+)/.exec(location.pathname)?.[1]
      ])
      if (generation !== currentGeneration) return
      for (const item of [...captured, ...found]) items.set(item.externalId, item)
      for (const id of pending) loaded.add(id)
      paintCards(items, settings.webUrl, accounts)
    } finally {
      busy = false
    }
  }

  return { reset, update, has: (id: string) => loaded.has(id) }
}
