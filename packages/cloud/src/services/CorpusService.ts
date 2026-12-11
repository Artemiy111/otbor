import type {
  ApiError,
  EmployerDetail,
  EmployerLookupItem,
  EmployerSummary,
  HydrationTarget,
  IngestResult,
  KeywordMatchRecord,
  HhAccountId,
  PresetFilter,
  VacancyDetail,
  VacancyDraft,
  VacancyLookupItem,
  VacancySummary
} from "@otbor/contract"
import { NotFound, parsePresetFilter } from "@otbor/contract"
import {
  ANALYSIS_PROMPT_VERSION,
  detectVacancyTextFacts,
  extractContactsFromText,
  matchLexicon,
  mergeTextFacts
} from "@otbor/domain"
import { sql } from "drizzle-orm"
import { Effect, Context, Layer } from "effect"
import type { Executor } from "../db/Database.ts"
import { Database } from "../db/Database.ts"
import { CurrentUser } from "./CurrentUser.ts"
import * as ContactRepository from "../repositories/ContactRepository.ts"
import * as ConversationRepository from "../repositories/ConversationRepository.ts"
import * as LexiconRepository from "../repositories/LexiconRepository.ts"
import * as DecisionRepository from "../repositories/DecisionRepository.ts"
import * as EmployerRepository from "../repositories/EmployerRepository.ts"
import * as VacancyAnalysisRepository from "../repositories/VacancyAnalysisRepository.ts"
import * as VacancyRepository from "../repositories/VacancyRepository.ts"
import { relinkConversations } from "./PersonService.ts"
import { toStorageError, stableHash } from "./support.ts"

interface LookupApplicationRow {
  readonly id: string
  readonly hh_account_id: string
  readonly state: string
  readonly hh_status: string | null
  readonly resume_id: string | null
  readonly account_name: string | null
  readonly account_color: string | null
  readonly resume_title: string | null
  readonly resume_code: string | null
}

const toKeywordMatch = (match: LexiconRepository.StoredMatch): KeywordMatchRecord => ({
  keywordId: match.keywordId as KeywordMatchRecord["keywordId"],
  term: match.term,
  aliasId: match.aliasId as KeywordMatchRecord["aliasId"],
  matchedForm: match.matchedForm,
  typo: match.typo,
  inTitle: match.inTitle,
  titleCount: match.titleCount,
  inBody: match.inBody,
  bodyCount: match.bodyCount,
  inSkills: match.inSkills
})

const contentHash = (draft: VacancyDraft): string =>
  stableHash({
    title: draft.title,
    descriptionText: draft.descriptionText ?? null,
    skills: [...(draft.skills ?? [])].sort(),
    salary: draft.salary ?? null,
    workFormats: draft.workFormats ?? [],
    seniority: draft.seniority ?? "unknown",
    publishedAt: draft.publishedAt ?? null,
    archived: draft.archived ?? false,
    employer: draft.employer ?? null,
    areaName: draft.areaName ?? null
  })

const persistDraft = (tx: Executor, draft: VacancyDraft, contactUserId: string) =>
  Effect.gen(function*() {
    const source = draft.source ?? "hh"
    const existing = yield* VacancyRepository.findByExternal(tx, source, draft.externalId)
    const effective = VacancyRepository.mergeStubDescription(draft, existing)
    const hash = contentHash(effective)

    if (existing !== null && existing.contentHash === hash) {
      yield* VacancyRepository.touch(tx, existing.id)
      if (draft.hhSignals !== undefined) {
        yield* VacancyRepository.mergeHhSignals(tx, existing.id, draft.hhSignals)
      }
      // Counts are not part of the content hash: hydrating an unchanged page must still store them.
      if (draft.responsesTotal != null || draft.responsesVacancy != null) {
        yield* VacancyRepository.mergeResponseCounts(tx, existing.id, {
          total: draft.responsesTotal ?? null,
          vacancy: draft.responsesVacancy ?? null
        })
      }
      return { status: "skipped" as const, row: existing }
    }

    const employerRow =
      effective.employer === null || effective.employer === undefined
        ? null
        : yield* VacancyRepository.upsertEmployer(tx, source, effective.employer)

    const [vacancyRow] = yield* VacancyRepository.upsertVacancy(tx, {
      draft: effective,
      employerId: employerRow?.[0]?.id ?? null,
      contentHash: hash,
      source
    })

    const vacancyId = vacancyRow!.id
    const skills = effective.skills ?? []

    yield* VacancyRepository.replaceSkills(tx, vacancyId, skills)
    yield* VacancyRepository.insertSnapshot(tx, {
      vacancyId,
      contentHash: hash,
      raw: effective.raw ?? null,
      descriptionText: effective.descriptionText ?? null,
      adapter: source
    })
    yield* VacancyRepository.insertResponseSample(tx, {
      vacancyId,
      total: effective.responsesTotal ?? null,
      vacancy: effective.responsesVacancy ?? null
    })

    const entries = yield* LexiconRepository.loadEntries(tx)
    const matches = matchLexicon(entries, {
      title: effective.title,
      body: effective.descriptionText ?? "",
      skills
    })
    yield* LexiconRepository.replaceMatches(tx, vacancyId, matches)

    // HR contact details are extracted from the vacancy text, never invented.
    const extraction = extractContactsFromText(
      [effective.title, effective.descriptionText ?? ""].filter(Boolean).join("\n")
    )
    if (extraction.contacts.length > 0) {
      yield* ContactRepository.upsertMany(tx, {
        userId: contactUserId,
        contacts: extraction.contacts,
        source: "hh_vacancy",
        vacancyId,
        employerId: employerRow?.[0]?.id ?? null
      })
    }

    const row = yield* VacancyRepository.findById(tx, vacancyId)
    return { status: existing === null ? ("inserted" as const) : ("updated" as const), row: row! }
  })

export interface RematchProgress {
  readonly running: boolean
  readonly processed: number
  readonly total: number
}

const REMATCH_BATCH = 200

export interface CorpusServiceShape {
  readonly ingest: (
    drafts: ReadonlyArray<VacancyDraft>,
    options?: { readonly userId?: string }
  ) => Effect.Effect<IngestResult, ApiError>
  readonly list: (
    filter: Omit<VacancyRepository.VacancyFilter, "extraWhere"> & { readonly filter?: PresetFilter }
  ) => Effect.Effect<
    {
      readonly items: ReadonlyArray<VacancySummary>
      readonly total: number
      readonly scopeHhAccountId: HhAccountId | null
      readonly counts: {
        readonly all: number
        readonly apply: number
        readonly applied: number
        readonly notApplied: number
        readonly fresh?: number
      }
    },
    ApiError
  >
  readonly get: (id: string) => Effect.Effect<VacancyDetail, ApiError>
  readonly lookup: (
    externalIds: ReadonlyArray<string>
  ) => Effect.Effect<ReadonlyArray<VacancyLookupItem>, ApiError>
  readonly recomputeKeywords: (id: string) => Effect.Effect<number, ApiError>
  readonly rematchStart: () => Effect.Effect<
    { readonly started: boolean; readonly progress: RematchProgress },
    ApiError
  >
  readonly rematchStatus: () => Effect.Effect<RematchProgress, ApiError>
  readonly hydrationTargets: (
    filter: VacancyRepository.HydrationFilter
  ) => Effect.Effect<ReadonlyArray<HydrationTarget>, ApiError>
  readonly employers: (filter: EmployerRepository.EmployerFilter) => Effect.Effect<
    { readonly items: ReadonlyArray<EmployerSummary>; readonly total: number },
    ApiError
  >
  readonly employer: (id: string) => Effect.Effect<EmployerDetail, ApiError>
  /** История откликов в компании по внешним id работодателей, для расширения. */
  readonly employersLookup: (
    externalIds: ReadonlyArray<string>
  ) => Effect.Effect<ReadonlyArray<EmployerLookupItem>, ApiError>
}

export class CorpusService extends Context.Service<CorpusService, CorpusServiceShape>()(
  "otbor/cloud/CorpusService"
) {
  static readonly layer = Layer.effect(
    CorpusService,
    Effect.gen(function*() {
      const database = yield* Database
      const currentUser = yield* CurrentUser

      const ingest: CorpusServiceShape["ingest"] = (drafts, options = {}) =>
        Effect.gen(function*() {
          if (drafts.length === 0) {
            return { inserted: 0, updated: 0, skipped: 0, items: [] }
          }

          const contactUserId = options.userId ?? currentUser.userId

          return yield* database
            .asOwner((tx) =>
              Effect.gen(function*() {
                let inserted = 0
                let updated = 0
                let skipped = 0
                const items: Array<VacancySummary> = []

                for (const draft of drafts) {
                  const result = yield* persistDraft(tx, draft, contactUserId)
                  if (result.status === "inserted") inserted += 1
                  else if (result.status === "updated") updated += 1
                  else skipped += 1
                  items.push(VacancyRepository.toSummary(result.row))
                }

                // Диалоги, ждавшие эти вакансии (ссылка из Telegram, которой не было в
                // базе), перелинковываются: ссылка превращается в связь, а главная
                // вакансия выбирается заново.
                const waiting = yield* ConversationRepository.conversationsAwaitingVacancies(
                  tx,
                  contactUserId,
                  "hh",
                  drafts.filter((draft) => (draft.source ?? "hh") === "hh").map((draft) => draft.externalId)
                )
                for (const conversationId of waiting) {
                  yield* relinkConversations(tx, contactUserId, conversationId)
                }

                return { inserted, updated, skipped, items }
              })
            )
            .pipe(Effect.mapError(toStorageError("vacancy.ingest")))
        })

      const list: CorpusServiceShape["list"] = ({ filter: ruleFilter, ...filter }) =>
        database
          .asUser(currentUser.userId, (tx) =>
            VacancyRepository.list(tx, {
              ...filter,
              userId: currentUser.userId,
              ...(ruleFilter === undefined
                ? {}
                : {
                    extraWhere: LexiconRepository.vacancyFilterSql(
                      parsePresetFilter(ruleFilter),
{ userId: currentUser.userId }
                    )
                  })
            })
          )
          .pipe(Effect.mapError(toStorageError("vacancy.list")))

      const get: CorpusServiceShape["get"] = (id) =>
        Effect.gen(function*() {
          const detail = yield* database
            .asUser(currentUser.userId, (tx) =>
              Effect.gen(function*() {
                const row = yield* VacancyRepository.findById(tx, id)
                if (row === null) return null
                const keywords = yield* LexiconRepository.matchesFor(tx, id)
                const hhSignals = yield* VacancyRepository.hhSignalsOf(tx, id)
                const analysis = yield* VacancyAnalysisRepository.get(tx, id, ANALYSIS_PROMPT_VERSION)
                return { row, keywords, hhSignals, analysis }
              })
            )
            .pipe(Effect.mapError(toStorageError("vacancy.get")))

          if (detail === null) {
            return yield* new NotFound({ entity: "Vacancy", id })
          }

          return {
            vacancy: VacancyRepository.toSummary(detail.row),
            descriptionText: detail.row.descriptionText ?? "",
            descriptionHtml: detail.row.descriptionHtml,
            skills: detail.row.skills,
            keywords: detail.keywords.map(toKeywordMatch),
            facts: {
              hh: detail.hhSignals,
              text: mergeTextFacts(
                detectVacancyTextFacts(detail.row.descriptionText),
                detail.analysis?.facts ?? null
              )
            },
            responsesTotal: detail.row.responsesTotal ?? null,
            responsesVacancy: detail.row.responsesVacancy ?? null
          }
        })

      const lookup: CorpusServiceShape["lookup"] = (externalIds) =>
        database
          .asUser(currentUser.userId, (tx) =>
            Effect.gen(function*() {
              const items: Array<VacancyLookupItem> = []
              const unique = [...new Set(externalIds)].slice(0, 100)
              for (const externalId of unique) {
                const row = yield* VacancyRepository.findByExternal(tx, "hh", externalId)
                if (row === null) continue
                const [decision] = yield* DecisionRepository.list(tx, currentUser.userId, {
                  latestPerVacancy: true,
                  sort: "priority",
                  limit: 1,
                  vacancyFilter: sql`vacancy.id = ${row.id}`
                })
                const applications = yield* tx.execute(sql`
                  select a.id, a.hh_account_id, a.state, a.hh_status, a.resume_id::text as resume_id,
                    coalesce(h.label, nullif(btrim(concat_ws(' ', h.first_name, h.last_name)), '')) as account_name,
                    h.color as account_color, r.title as resume_title, rc.code as resume_code
                  from application a
                  join hh_account h on h.id = a.hh_account_id
                  left join resume r on r.id = a.resume_id
                  left join lateral (
                    select letter || case when count(*) over () > 1 then (row_number() over (order by created_at desc))::text else '' end as code, id
                    from (
                      select id, created_at, upper(left(btrim(title), 1)) as letter from resume
                      where hh_account_id = a.hh_account_id
                    ) same
                    where r.id is not null and same.letter = upper(left(btrim(r.title), 1))
                  ) rc on rc.id = a.resume_id
                  where a.user_id = ${currentUser.userId} and a.vacancy_id = ${row.id}
                  order by h.created_at, r.title nulls last, a.updated_at desc
                  limit 40`)
                items.push({
                  externalId,
                  vacancy: VacancyRepository.toSummary(row),
                  decision: decision ?? null,
                  applications: (applications.rows as unknown as ReadonlyArray<LookupApplicationRow>).map((a) => ({
                    id: a.id as VacancyLookupItem["applications"][number]["id"],
                    hhAccountId: a.hh_account_id as VacancyLookupItem["applications"][number]["hhAccountId"],
                    hhAccountName: a.account_name,
                    hhAccountColor: a.account_color,
                    resumeId: a.resume_id,
                    resumeTitle: a.resume_title,
                    resumeCode: a.resume_code,
                    state: a.state as VacancyLookupItem["applications"][number]["state"],
                    hhStatus: a.hh_status
                  }))
                })
              }
              return items
            })
          )
          .pipe(Effect.mapError(toStorageError("vacancy.lookup")))

      const recomputeKeywords: CorpusServiceShape["recomputeKeywords"] = (id) =>
        Effect.gen(function*() {
          const count = yield* database
            .asOwner((tx) =>
              Effect.gen(function*() {
                const row = yield* VacancyRepository.findById(tx, id)
                if (row === null) return -1
                const entries = yield* LexiconRepository.loadEntries(tx)
                const matches = matchLexicon(entries, {
                  title: row.title,
                  body: row.descriptionText ?? "",
                  skills: row.skills
                })
                yield* LexiconRepository.replaceMatches(tx, id, matches)
                return matches.length
              })
            )
            .pipe(Effect.mapError(toStorageError("vacancy.recompute")))

          if (count < 0) return yield* new NotFound({ entity: "Vacancy", id })
          return count
        })

      // Single-flight state of the batch re-match; one process, one run.
      let rematch: RematchProgress = { running: false, processed: 0, total: 0 }

      const rematchBatches = Effect.gen(function*() {
        let afterId: string | null = null
        while (true) {
          const page: ReadonlyArray<LexiconRepository.RematchRow> = yield* database.asOwner((tx) =>
            Effect.gen(function*() {
              const rows = yield* LexiconRepository.rematchPage(tx, afterId, REMATCH_BATCH)
              // Entries are reloaded per batch so edits made mid-run are picked up.
              const entries = yield* LexiconRepository.loadEntries(tx)
              for (const row of rows) {
                const matches = matchLexicon(entries, {
                  title: row.title,
                  body: row.descriptionText ?? "",
                  skills: row.skills
                })
                yield* LexiconRepository.replaceMatches(tx, row.id, matches)
              }
              return rows
            })
          )
          if (page.length === 0) return
          afterId = page[page.length - 1]!.id
          rematch = { ...rematch, processed: rematch.processed + page.length }
        }
      })

      const rematchStart: CorpusServiceShape["rematchStart"] = () =>
        Effect.gen(function*() {
          if (rematch.running) return { started: false, progress: rematch }
          const total = yield* database
            .asOwner((tx) => LexiconRepository.countVacancies(tx))
            .pipe(Effect.mapError(toStorageError("lexicon.rematch")))
          rematch = { running: true, processed: 0, total }
          yield* rematchBatches.pipe(
            Effect.tapCause((cause) => Effect.logError("lexicon rematch failed", cause)),
            Effect.ignore,
            Effect.ensuring(Effect.sync(() => {
              rematch = { ...rematch, running: false }
            })),
            Effect.forkDetach
          )
          return { started: true, progress: rematch }
        })

      const rematchStatus: CorpusServiceShape["rematchStatus"] = () => Effect.sync(() => rematch)

      const hydrationTargets: CorpusServiceShape["hydrationTargets"] = (filter) =>
        database
          .asUser(currentUser.userId, (tx) => VacancyRepository.listNeedingHydration(tx, filter))
          .pipe(Effect.mapError(toStorageError("vacancy.hydrationTargets")))

      const employers: CorpusServiceShape["employers"] = (filter) =>
        database
          .asUser(currentUser.userId, (tx) =>
            EmployerRepository.list(tx, { ...filter, userId: currentUser.userId })
          )
          .pipe(Effect.mapError(toStorageError("employer.list")))

      const employer: CorpusServiceShape["employer"] = (id) =>
        Effect.gen(function*() {
          const detail = yield* database
            .asUser(currentUser.userId, (tx) =>
              EmployerRepository.findById(tx, id, { userId: currentUser.userId })
            )
            .pipe(Effect.mapError(toStorageError("employer.get")))

          if (detail === null) {
            return yield* new NotFound({ entity: "Employer", id })
          }
          return detail
        })

      const employersLookup: CorpusServiceShape["employersLookup"] = (externalIds) =>
        database
          .asUser(currentUser.userId, (tx) => EmployerRepository.lookupRespondedAccounts(tx, externalIds))
          .pipe(Effect.mapError(toStorageError("employer.lookup")))

      return CorpusService.of({
        ingest,
        list,
        get,
        lookup,
        recomputeKeywords,
        rematchStart,
        rematchStatus,
        hydrationTargets,
        employers,
        employer,
        employersLookup
      })
    })
  )
}
