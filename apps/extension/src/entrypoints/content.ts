import { defineContentScript } from "wxt/utils/define-content-script"
import { browser } from "wxt/browser"
import type { EmployerLookupItem, VacancyDraft } from "@otbor/contract"
import type { CaptureReply, Reply, Request, Settings } from "@/messages.ts"
import {
  onVacancySync,
  renderVacancy,
  vacancyRowsMissing,
  type PanelState
} from "@/overlay.ts"
import { employerExternalIdOf, externalIdOf, pageKind, readEmployerSearch, readSearch, readVacancy } from "@/page.ts"
import { loadSettings } from "@/settings.ts"
import { startResponseWatch } from "@/respond.ts"
import { installPerf, lazyImages } from "@/perf.ts"
import { cardIds, createCardController } from "@/cards.ts"

export default defineContentScript({
  matches: ["*://*.hh.ru/*"],
  runAt: "document_idle",
  main() {
    const send = async <T>(request: Request): Promise<T> => {
      const reply = (await browser.runtime.sendMessage(request)) as Reply<T> | undefined
      if (reply === undefined) throw new Error("Нет ответа от расширения")
      if (!reply.ok) throw new Error(reply.error)
      return reply.value
    }

    const isOffline = (message: string): boolean => /fetch|network|ECONNREFUSED|Failed to|RpcClientError|Transport/i.test(message)

    let running = false
    let employerAccounts: ReadonlyMap<string, EmployerLookupItem> = new Map()
    let panel: {
      readonly state: PanelState
      readonly settings: Settings
      readonly employers: ReadonlyMap<string, EmployerLookupItem>
    } | null = null

    const show = (state: PanelState, settings: Settings): void => {
      panel = { state, settings, employers: employerAccounts }
      renderVacancy(state, settings, employerAccounts)
    }

    /** История откликов по компаниям; сбой не мешает нарисовать остальное. */
    const employers = async (
      externalIds: ReadonlyArray<string | null | undefined>
    ): Promise<ReadonlyMap<string, EmployerLookupItem>> => {
      const ids = [...new Set(externalIds.filter((id): id is string => id != null && id !== ""))]
      if (ids.length === 0) return new Map()
      try {
        const batches = await Promise.all(
          Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) =>
            send<ReadonlyArray<EmployerLookupItem>>({ type: "employers", externalIds: ids.slice(index * 100, (index + 1) * 100) })
          )
        )
        const items = batches.flat()
        return new Map(items.map((item) => [item.externalId, item]))
      } catch (error) {
        console.warn("[otbor] employer lookup", error)
        return new Map()
      }
    }

    const cardController = createCardController(send, employers)
    const cardControllerNeedsData = () => cardIds().some((id) => !cardController.has(id))

    let lastUrl = ""
    let responses: ReturnType<typeof startResponseWatch> | null = null

    /** `force`: the operator pressed the sync button, so save the page even when auto-capture is off. */
    const run = async (fresh: boolean, force = false): Promise<void> => {
      if (running) return
      running = true
      if (lastUrl !== location.href) cardController.reset()
      lastUrl = location.href
      const settings: Settings = await loadSettings()
      const kind = pageKind()
      employerAccounts = new Map()
      try {
        if (kind === "vacancy") {
          show({ status: "loading" }, settings)
          const externalId = externalIdOf()
          if (externalId === null) return
          let reply: CaptureReply | null = null
          let saved: "inserted" | "updated" | "skipped" = "skipped"
          let employerId: string | null = employerExternalIdOf()
          if (settings.autoCapture || force) {
            const draft: VacancyDraft = await readVacancy(fresh)
            employerId = draft.employer?.externalId ?? employerId
            reply = await send<CaptureReply>({ type: "capture", drafts: [draft], evaluate: true })
            saved = reply.inserted > 0 ? "inserted" : reply.updated > 0 ? "updated" : "skipped"
          }
          const items = reply?.items ?? (await send<CaptureReply["items"]>({ type: "lookup", externalIds: [externalId] }))
          employerAccounts = await employers([employerId])
          const item = items.find((i) => i.externalId === externalId)
          show({ status: "ok", item, saved }, settings)
          await responses?.maybeOpen(settings).catch((error) => console.warn("[otbor] open response", error))
        } else if (kind === "search" || kind === "employer") {
          if (kind === "search") await cardController.update(settings, await readSearch(fresh))
          else {
            const visible = new Set(cardIds())
            const drafts = settings.autoCapture && visible.size > 0 ? await readEmployerSearch().catch(() => []) : []
            await cardController.update(settings, drafts.filter((draft) => visible.has(draft.externalId)))
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (kind === "vacancy") {
          show(
            isOffline(message)
              ? { status: "offline", message: "Запустите `otbor up` или проверьте адрес в настройках расширения." }
              : { status: "error", message },
            settings
          )
        } else {
          console.warn("[otbor]", message)
        }
      } finally {
        running = false
      }
    }

    // hh is a React app: it re-renders cards and the header block after we paint.
    // Repaint from the cached data (no requests) whenever our markup is gone.
    let repaint: ReturnType<typeof setTimeout> | undefined
    let updatingCards = false
    const watch = () => {
      new MutationObserver(() => {
        clearTimeout(repaint)
        repaint = setTimeout(() => {
          responses?.check()
          if (pageKind() === "search" || pageKind() === "employer") lazyImages()
          if (running) return
          if ((pageKind() === "search" || pageKind() === "employer") && !updatingCards) {
            updatingCards = true
            void loadSettings().then(async (settings) => {
              const drafts = pageKind() === "employer" && settings.autoCapture && cardControllerNeedsData()
                ? await readEmployerSearch().catch(() => [])
                : []
              const visible = new Set(cardIds())
              await cardController.update(settings, pageKind() === "employer" ? drafts.filter((draft) => visible.has(draft.externalId)) : drafts)
            }).catch((error) => console.warn("[otbor] cards", error)).finally(() => { updatingCards = false })
          }
          if (pageKind() === "vacancy" && panel !== null && vacancyRowsMissing()) {
            renderVacancy(panel.state, panel.settings, panel.employers)
          }
        }, 300)
      }).observe(document.body, { childList: true, subtree: true })
    }

    onVacancySync(() => void run(true, true))

    const start = () => {
      installPerf()
      responses = startResponseWatch(send)
      responses.check()
      watch()
      void run(false)
      // hh moves between result pages and vacancies without a full reload.
      setInterval(() => {
        // The response form appears without a navigation (a popup, a toggle).
        responses?.check()
        if (location.href !== lastUrl && !running) void run(true)
      }, 1000)
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true })
    else start()
  }
})
