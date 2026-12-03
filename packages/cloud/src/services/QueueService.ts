import type {
  ApiError,
  CaptchaAttemptReport,
  RunnerExit,
  RunnerId,
  RunnerJob,
  RunnerRegistration,
  HeartbeatResult,
  JobKind,
  QueueConcurrency,
  QueueJob,
  QueueStats,
  UserSettings
} from "@otbor/contract"
import { RunnerRejected, NotFound } from "@otbor/contract"
import { REPEATED_FAILURE_TAGS } from "@otbor/domain"
import { sql } from "drizzle-orm"
import { Cause, Config, Context, Effect, Layer } from "effect"
import { generateRunnerToken, hashRunnerToken } from "../auth/runnerToken.ts"
import { Database } from "../db/Database.ts"
import * as CaptchaAttemptRepository from "../repositories/CaptchaAttemptRepository.ts"
import * as ApplicationRepository from "../repositories/ApplicationRepository.ts"
import * as ApplyFilterRepository from "../repositories/ApplyFilterRepository.ts"
import * as HhAccountRepository from "../repositories/HhAccountRepository.ts"
import * as RunnerRepository from "../repositories/RunnerRepository.ts"
import * as SettingsRepository from "../repositories/SettingsRepository.ts"
import * as SubmitPacingRepository from "../repositories/SubmitPacingRepository.ts"
import * as QueueRepository from "../repositories/QueueRepository.ts"
import { AutoApplyRunner } from "./AutoApplyRunner.ts"
import { CurrentUser } from "./CurrentUser.ts"
import { attemptArtifacts } from "./applyRules.ts"
import { completeFitInference } from "./fitJudge.ts"
import { stageHandlers, type AppState } from "./completion/index.ts"
import { nextSequence, reconcileJob, targetFor } from "./jobs.ts"
import { toStorageError } from "./support.ts"
import { DEFAULT_DAILY_APPLY_LIMIT } from "./dailyLimit.ts"
import { settingsDefaultsFromEnv } from "./SettingsService.ts"

export { exitDetail } from "./completion/index.ts"

/* -------------------------------------------------------------------------- */
/* Outcomes                                                                   */
/* -------------------------------------------------------------------------- */

type Failure =
  | { readonly _tag: "not_found"; readonly entity: string; readonly id: string }
  | { readonly _tag: "rejected"; readonly message: string }

type Outcome<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: Failure }

const ok = <A>(value: A): Outcome<A> => ({ ok: true, value })
const fail = (failure: Failure): Outcome<never> => ({ ok: false, failure })

const raise = (failure: Failure): ApiError =>
  failure._tag === "not_found"
    ? new NotFound({ entity: failure.entity, id: failure.id })
    : new RunnerRejected({ message: failure.message })

const unwrap = <A>(outcome: Outcome<A>): Effect.Effect<A, ApiError> =>
  outcome.ok ? Effect.succeed(outcome.value) : Effect.fail(raise(outcome.failure))

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/** One message for unknown, unregistered and revoked runners alike. */
const invalidToken = "invalid runner token; register again to receive a new one"

/** Из каких состояний завершение задачи вправе перевести заявку в `to`. */
const transitionFrom = (
  to: AppState,
  stage: RunnerJob["stage"]
): ReadonlyArray<AppState> =>
  to === "submitted"
    ? ["submitting", "needs_human", "failed"]
    : to === "submitting"
      ? ["queued", "submitting"]
      : to === "needs_human"
        ? ["draft", "queued", "submitting", "needs_human", "failed"]
        : to === "failed"
          ? ["draft", "queued", "submitting", "needs_human", "failed"]
          : (to === "draft" || to === "preparing") && stage === "reconcile"
            ? ["submitting", "needs_human", "failed"]
            : ["draft", "queued"]

const asAttemptStage = (
  stage: RunnerJob["stage"]
): "prepare" | "submit" | "reconcile" | null =>
  stage === "prepare" || stage === "submit" || stage === "reconcile" ? stage : null

export interface RegisterInput {
  readonly name: string
  readonly kinds: ReadonlyArray<JobKind>
  readonly accounts: ReadonlyArray<string>
}

export interface LeaseInput {
  readonly runnerId: string
  /** Device token from `register`; every runner request proves it. */
  readonly token: string
  readonly kinds: ReadonlyArray<JobKind>
  readonly accounts: ReadonlyArray<string>
  readonly waitSeconds?: number
  /** Потоки раннера, если он их сообщил. */
  readonly concurrency?: number
}

export interface HeartbeatInput {
  readonly runnerId: string
  readonly token: string
  readonly jobId: string
  readonly leaseId: string
  readonly epoch: number
}

export interface CompleteInput extends HeartbeatInput {
  readonly exit: RunnerExit
  /** Попытки распознать капчу за время задачи. */
  readonly captcha?: ReadonlyArray<CaptchaAttemptReport> | undefined
}

export interface RevokeResult {
  readonly runnerId: RunnerId
  readonly revoked: boolean
}

export interface CompleteResult {
  readonly status: string
  readonly accepted: boolean
  readonly message?: string | null
}

/** Итог завершения вместе с заявками, которые раннер двигает после коммита. */
interface Completed extends CompleteResult {
  readonly advance: ReadonlyArray<string>
}

export interface QueueServiceShape {
  readonly stats: (kind?: string) => Effect.Effect<QueueStats, ApiError>
  readonly concurrency: () => Effect.Effect<QueueConcurrency, ApiError>
  readonly jobs: (options: {
    readonly status?: string
    readonly kind?: string
    readonly limit?: number
  }) => Effect.Effect<ReadonlyArray<RunnerJob>, ApiError>
  readonly search: (
    options: QueueRepository.QueueSearchOptions
  ) => Effect.Effect<{ readonly items: ReadonlyArray<QueueJob>; readonly total: number }, ApiError>
  readonly register: (input: RegisterInput) => Effect.Effect<RunnerRegistration, ApiError>
  readonly leaseNext: (
    input: LeaseInput
  ) => Effect.Effect<{ readonly job: RunnerJob | null; readonly runnerSlots: number }, ApiError>
  readonly heartbeat: (input: HeartbeatInput) => Effect.Effect<HeartbeatResult, ApiError>
  readonly complete: (input: CompleteInput) => Effect.Effect<CompleteResult, ApiError>
  readonly revoke: (input: { readonly runnerId: string }) => Effect.Effect<RevokeResult, ApiError>
}

export interface QueueServiceOptions {
  /** Daily sends per hh account when the account has no apply filter row. */
  readonly dailyApplyLimit: number
  /**
   * Двигать автозаявки раннером сразу после завершения задачи (по умолчанию да).
   * Тесты, которые сами вызывают проходы раннера, выключают: фоновый шаг
   * делал бы их порядок недетерминированным.
   */
  readonly advanceOnComplete?: boolean
  /*
   * Ниже - значения по умолчанию для настроек пользователя: они действуют, пока
   * у него нет строки `user_settings`. Дальше решает база (см. `SettingsService`).
   */
  /** Браузерных задач одного аккаунта у одного раннера разом (`OTBOR_ACCOUNT_BROWSER_CONCURRENCY`, 4). */
  readonly accountBrowserConcurrency?: number
  /** Из них действующих, submit и letter_attach (`OTBOR_ACCOUNT_SUBMIT_CONCURRENCY`, 1). */
  readonly accountSubmitConcurrency?: number
  /** Минимум секунд между двумя действующими задачами аккаунта (`OTBOR_ACCOUNT_SUBMIT_INTERVAL_SECONDS`, 75). 0 - без темпа. */
  readonly accountSubmitIntervalSeconds?: number
  /** Случайная надбавка к интервалу, процентов (`OTBOR_ACCOUNT_SUBMIT_JITTER_PERCENT`, 50). */
  readonly accountSubmitJitterPercent?: number
  /** Потоки раннера (`OTBOR_RUNNER_CONCURRENCY`, 6). */
  readonly runnerSlots?: number
  /** Пауза между чтениями формы аккаунта, секунд (по умолчанию 4). 0 - без темпа. */
  readonly accountFormReadIntervalSeconds?: number
}

/** Настройки по умолчанию из опций сервиса. */
const defaultsOf = (options: QueueServiceOptions): UserSettings => ({
  accountBrowserConcurrency:
    options.accountBrowserConcurrency ?? SettingsRepository.BUILTIN_SETTINGS.accountBrowserConcurrency,
  accountActingConcurrency:
    options.accountSubmitConcurrency ?? SettingsRepository.BUILTIN_SETTINGS.accountActingConcurrency,
  submitIntervalSeconds:
    options.accountSubmitIntervalSeconds ?? SettingsRepository.BUILTIN_SETTINGS.submitIntervalSeconds,
  submitJitterPercent:
    options.accountSubmitJitterPercent ?? SettingsRepository.BUILTIN_SETTINGS.submitJitterPercent,
  submitHourlyLimit: null,
  runnerSlots: options.runnerSlots ?? SettingsRepository.BUILTIN_SETTINGS.runnerSlots,
  formReadConcurrency: SettingsRepository.BUILTIN_SETTINGS.formReadConcurrency,
  formReadIntervalSeconds:
    options.accountFormReadIntervalSeconds ?? SettingsRepository.BUILTIN_SETTINGS.formReadIntervalSeconds,
  formReadJitterPercent: SettingsRepository.BUILTIN_SETTINGS.formReadJitterPercent,
  formReadBlockedFactor: SettingsRepository.BUILTIN_SETTINGS.formReadBlockedFactor,
  analysisEnabled: SettingsRepository.BUILTIN_SETTINGS.analysisEnabled,
  disabledHarnesses: SettingsRepository.BUILTIN_SETTINGS.disabledHarnesses
})

export class QueueService extends Context.Service<QueueService, QueueServiceShape>()(
  "otbor/cloud/QueueService"
) {
  /** Как `layer`, с переопределением остальных настроек. */
  static readonly layerConfigured = (overrides: Omit<QueueServiceOptions, "dailyApplyLimit">) =>
    Layer.unwrap(
      Effect.gen(function*() {
        const dailyApplyLimit = yield* Config.Int("OTBOR_DAILY_APPLY_LIMIT").pipe(
          Config.withDefault(DEFAULT_DAILY_APPLY_LIMIT)
        )
        const env = yield* settingsDefaultsFromEnv()
        return QueueService.layerWith({
          dailyApplyLimit,
          accountBrowserConcurrency: env.accountBrowserConcurrency,
          accountSubmitConcurrency: env.accountActingConcurrency,
          accountSubmitIntervalSeconds: env.submitIntervalSeconds,
          accountSubmitJitterPercent: env.submitJitterPercent,
          runnerSlots: env.runnerSlots,
          accountFormReadIntervalSeconds: env.formReadIntervalSeconds,
          ...overrides
        })
      })
    )

  /** Production layer: the fallback daily limit is `OTBOR_DAILY_APPLY_LIMIT` (default 200). */
  static readonly layer = QueueService.layerConfigured({})

  static readonly layerWith = (options: QueueServiceOptions) =>
  Layer.effect(
    QueueService,
    Effect.gen(function*() {
      const database = yield* Database
      const currentUser = yield* CurrentUser
      const autoApply = yield* AutoApplyRunner
      const defaults = defaultsOf(options)

      /**
       * После коммита завершения: раннер двигает автозаявки, которых ждала эта
       * задача (форма прочитана, письмо готово). Отдельный fiber: ответ
       * раннеру не ждёт раннера, сбой только в лог, расписание остаётся
       * запасным путём.
       */
      const advanceLater = (userId: string, applicationIds: ReadonlyArray<string>) =>
        autoApply.advance(userId, applicationIds).pipe(
          Effect.asVoid,
          Effect.catchCause((cause) =>
            Effect.logWarning(`autoapply advance after job completion failed: ${Cause.pretty(cause)}`)
          ),
          Effect.forkDetach,
          Effect.asVoid
        )

      const stats: QueueServiceShape["stats"] = (kind) =>
        database
          .asUser(currentUser.userId, (tx) => QueueRepository.stats(tx, kind))
          .pipe(Effect.mapError(toStorageError("queue.stats")))

      const concurrency: QueueServiceShape["concurrency"] = () =>
        database
          .asOwner((tx) =>
            Effect.gen(function*() {
              const settings = yield* SettingsRepository.effective(tx, currentUser.userId, defaults)
              return yield* QueueRepository.concurrency(tx, currentUser.userId, {
                browserCap: settings.accountBrowserConcurrency,
                actingCap: Math.min(settings.accountBrowserConcurrency, settings.accountActingConcurrency),
                submitIntervalSeconds: settings.submitIntervalSeconds,
                submitJitterPercent: settings.submitJitterPercent,
                submitHourlyLimit: settings.submitHourlyLimit,
                runnerSlots: settings.runnerSlots,
                formReadConcurrency: settings.formReadConcurrency,
                formReadIntervalSeconds: settings.formReadIntervalSeconds,
                formReadJitterPercent: settings.formReadJitterPercent,
                formReadBlockedFactor: settings.formReadBlockedFactor
              })
            })
          )
          .pipe(Effect.mapError(toStorageError("queue.concurrency")))

      const jobs: QueueServiceShape["jobs"] = (options) =>
        database
          .asUser(currentUser.userId, (tx) => QueueRepository.list(tx, options))
          .pipe(Effect.mapError(toStorageError("queue.list")))

      const search: QueueServiceShape["search"] = (options) =>
        database
          .asUser(currentUser.userId, (tx) => QueueRepository.search(tx, options))
          .pipe(Effect.mapError(toStorageError("queue.search")))

      const register: QueueServiceShape["register"] = (input) =>
        Effect.gen(function*() {
          // Generated per registration, including a re-registration: the token
          // is shown once and only its hash is stored.
          const token = generateRunnerToken()
          const tokenHash = hashRunnerToken(token)

          const outcome = yield* database
            .asUser(currentUser.userId, (tx) =>
              Effect.gen(function*() {
                if (input.name.trim() === "") {
                  return fail({ _tag: "rejected", message: "runner name must not be empty" })
                }

                if (input.accounts.length > 0) {
                  const rows = yield* tx.execute(sql`
                    select id from hh_account
                    where id in (${sql.join(
                      input.accounts.map((account) => sql`${account}`),
                      sql`, `
                    )})
                  `)
                  if (rows.rows.length !== input.accounts.length) {
                    return fail({
                      _tag: "rejected",
                      message: "every runner account must belong to the current user"
                    })
                  }
                }

                // Пустой список в CLI означает «все аккаунты», как и пустой
                // список типов задач. Привязываем их явно: иначе раннеру не
                // достаётся ни одной задачи с hh_account_id, и он простаивает.
                const accounts = input.accounts.length > 0
                  ? input.accounts
                  : (yield* tx.execute(sql`select id from hh_account`)).rows.map(
                    (row) => row.id as string
                  )

                const registration = yield* RunnerRepository.register(tx, {
                  userId: currentUser.userId,
                  name: input.name,
                  kinds: input.kinds,
                  accounts,
                  tokenHash
                })
                return ok({ ...registration, token })
              })
            )
            .pipe(Effect.mapError(toStorageError("runner.register")))

          const registration = yield* unwrap(outcome)

          // A rebind must drop the old runtime lease too. account_lease is
          // owner-only under RLS, so cleanup happens after the user-scoped
          // registration transaction commits.
          if (registration.accounts.length > 0) {
            const accounts = sql.join(
              registration.accounts.map((account) => sql`${account}`),
              sql`, `
            )
            yield* database
              .asOwner((tx) =>
                tx.execute(sql`
                  delete from account_lease
                  where hh_account_id in (${accounts}) and holder <> ${registration.id}
                `)
              )
              .pipe(Effect.mapError(toStorageError("runner.register")))
          }

          return registration
        })

      const claimOnce = (input: LeaseInput) =>
        database
          .asOwner((tx) =>
            Effect.gen(function*() {
              const claimed = yield* QueueRepository.claim(tx, {
                holder: input.runnerId,
                kinds: input.kinds,
                accounts: input.accounts,
                browserConcurrency: defaults.accountBrowserConcurrency,
                actingConcurrency: defaults.accountActingConcurrency,
                submitIntervalSeconds: defaults.submitIntervalSeconds,
                submitJitterPercent: defaults.submitJitterPercent,
                submitHourlyLimit: defaults.submitHourlyLimit,
                formReadConcurrency: defaults.formReadConcurrency,
                formReadIntervalSeconds: defaults.formReadIntervalSeconds
              })
              if (claimed === null) return null

              const { job } = claimed

              // A submit job is leased only if it can immediately become the
              // single in-flight attempt; the queue filter already enforces
              // this, but the application write is the authority.
              if (job.stage === "submit" && claimed.applicationId !== null) {
                const moved = yield* ApplicationRepository.transition(
                  tx,
                  claimed.userId,
                  claimed.applicationId,
                  "submitting",
                  { from: ["queued"], patch: { lastError: null } }
                )
                if (moved === null) {
                  yield* QueueRepository.complete(tx, {
                    jobId: job.id,
                    leaseId: job.leaseId!,
                    epoch: job.leaseEpoch,
                    holder: input.runnerId,
                    status: "cancelled",
                    lastError: "application left the queued state before submit"
                  })
                  return null
                }
              }

              const stage = asAttemptStage(job.stage)
              if (stage !== null && claimed.applicationId !== null) {
                yield* ApplicationRepository.appendAttempt(tx, {
                  userId: claimed.userId,
                  applicationId: claimed.applicationId,
                  stage,
                  runnerId: input.runnerId
                })
              }

              return job
            })
          )
          .pipe(Effect.mapError(toStorageError("runner.lease")))

      const leaseNext: QueueServiceShape["leaseNext"] = (input) =>
        Effect.gen(function*() {
          const authenticated = yield* database
            .asUser(currentUser.userId, (tx) =>
              RunnerRepository.authenticate(tx, input.runnerId, hashRunnerToken(input.token))
            )
            .pipe(Effect.mapError(toStorageError("runner.lease")))
          if (!authenticated) {
            return yield* new RunnerRejected({ message: invalidToken })
          }

          // Every poll is proof of life; the health page and the job queue read it.
          yield* database
            .asUser(currentUser.userId, (tx) => RunnerRepository.touch(tx, input.runnerId, input.concurrency))
            .pipe(Effect.mapError(toStorageError("runner.lease")))

          const registered = yield* database
            .asUser(currentUser.userId, (tx) =>
              RunnerRepository.accountsFor(tx, input.runnerId)
            )
            .pipe(Effect.mapError(toStorageError("runner.lease")))

          // A runner may only pull work for accounts bound to it.
          const accounts = input.accounts.length === 0 ? registered : input.accounts.filter(
            (account) => registered.includes(account)
          )

          const deadline = Date.now() + Math.min(Math.max(input.waitSeconds ?? 0, 0), 30) * 1_000

          // Число потоков раннера читаем на каждом ответе, в том числе пустом:
          // так правка в настройках доходит до работающего раннера без перезапуска.
          const slots = () =>
            database
              .asUser(currentUser.userId, (tx) =>
                SettingsRepository.effective(tx, currentUser.userId, defaults)
              )
              .pipe(
                Effect.map((settings) => settings.runnerSlots),
                Effect.mapError(toStorageError("runner.lease"))
              )

          while (true) {
            const job = yield* claimOnce({ ...input, accounts })
            if (job !== null) return { job, runnerSlots: yield* slots() }
            if (Date.now() >= deadline) return { job: null, runnerSlots: yield* slots() }
            yield* Effect.sleep("750 millis")
          }
        })

      const heartbeat: QueueServiceShape["heartbeat"] = (input) =>
        Effect.gen(function*() {
          const result = yield* database
            .asUser(currentUser.userId, (tx) =>
              Effect.gen(function*() {
                if (
                  !(yield* RunnerRepository.authenticate(
                    tx,
                    input.runnerId,
                    hashRunnerToken(input.token)
                  ))
                ) {
                  return { tag: "bad_token" } as const
                }
                yield* RunnerRepository.touch(tx, input.runnerId)
                // Последний взгляд перед кликом: галочка могла включиться уже
                // после того, как автоотправка встала в очередь или была взята
                // раннером. Ручные отправки проверка не трогает.
                const blocked = yield* QueueRepository.letterBlockedSubmit(tx, input.jobId)
                if (blocked !== null) {
                  yield* ApplicationRepository.transition(
                    tx,
                    currentUser.userId,
                    blocked.applicationId,
                    "needs_human",
                    {
                      from: ["queued", "submitting"],
                      patch: {
                        lastError: ApplyFilterRepository.LETTER_REQUIRED_MESSAGE,
                        blockedReason: "kit_refused"
                      }
                    }
                  )
                  yield* QueueRepository.cancelActiveSubmit(tx, blocked.applicationId)
                  return { tag: "blocked" } as const
                }
                const alive = yield* QueueRepository.heartbeat(tx, {
                  jobId: input.jobId,
                  leaseId: input.leaseId,
                  epoch: input.epoch,
                  holder: input.runnerId
                })
                return { tag: "alive", alive } as const
              })
            )
            .pipe(Effect.mapError(toStorageError("runner.heartbeat")))

          if (result.tag === "bad_token") {
            return yield* new RunnerRejected({ message: invalidToken })
          }
          if (result.tag === "blocked") {
            return { ok: false, reason: ApplyFilterRepository.LETTER_REQUIRED_MESSAGE }
          }
          return result.alive
            ? { ok: true, reason: null }
            : { ok: false, reason: "lease expired or was superseded; stop working" }
        })

      const complete: QueueServiceShape["complete"] = (input) =>
        Effect.gen(function*() {
          const outcome = yield* database
            .asUser(currentUser.userId, (tx) =>
              Effect.gen(function*() {
                if (
                  !(yield* RunnerRepository.authenticate(
                    tx,
                    input.runnerId,
                    hashRunnerToken(input.token)
                  ))
                ) {
                  return fail({ _tag: "rejected", message: invalidToken })
                }

                const ctx = yield* QueueRepository.context(tx, input.jobId)
                if (ctx === null || ctx.userId !== currentUser.userId) {
                  return fail({ _tag: "not_found", entity: "RunnerJob", id: input.jobId })
                }

                const { job } = ctx
                if (
                  job.leaseId !== input.leaseId ||
                  job.leaseEpoch !== input.epoch ||
                  ctx.lockedBy !== input.runnerId
                ) {
                  return fail({
                    _tag: "rejected",
                    message: "stale lease: another performer owns this job"
                  })
                }

                const exit = input.exit
                // Решение по стадии: что стало с задачей и заявкой.
                const decided = yield* stageHandlers[job.stage](tx, ctx, exit, options)
                const { status, message, runAt, appState, appPatch, enqueue, jobResult, reconcileKept, settle } =
                  decided

                const accepted = yield* QueueRepository.complete(tx, {
                  jobId: job.id,
                  leaseId: input.leaseId,
                  epoch: input.epoch,
                  holder: input.runnerId,
                  status,
                  lastError: message,
                  result: jobResult,
                  runAt
                })

                if (!accepted) {
                  return ok<Completed>({
                    status: job.status,
                    accepted: false,
                    message: "stale lease",
                    advance: []
                  })
                }

                // Журнал капчи: какая модель читала, что ответила и приняла ли hh.
                if (input.captcha !== undefined && input.captcha.length > 0) {
                  yield* CaptchaAttemptRepository.record(tx, {
                    userId: ctx.userId,
                    hhAccountId: ctx.hhAccountId,
                    jobId: job.id,
                    stage: job.stage,
                    attempts: input.captcha
                  })
                }

                // A login page where a session was expected proves the cookies
                // are dead: record it so status and health show the account.
                if (exit.tag === "session_expired" && ctx.applicationId !== null) {
                  const owner = yield* ApplicationRepository.findAny(tx, ctx.applicationId)
                  if (owner !== null) {
                    yield* HhAccountRepository.setSession(tx, {
                      userId: ctx.userId,
                      id: owner.hhAccountId,
                      state: "expired",
                      error: exit.message ?? "hh redirected to the login page"
                    })
                  }
                }

                // Капча от hh: отправки аккаунта встают на паузу и сами возобновятся
                // (`captchaAutoResume`, пауза растёт). Читающие задачи идут.
                if (ctx.hhAccountId !== null && exit.tag === "captcha") {
                  const blocked = yield* SubmitPacingRepository.recordCaptcha(tx, ctx.userId, ctx.hhAccountId)
                  if (blocked) {
                    yield* Effect.logWarning(
                      `hh asked for a captcha (${job.stage}); submits of the account are paused and will retry automatically`
                    )
                  }
                }

                // A fit judgement may be waiting for this inference job: store
                // it and re-decide the vacancy in the same transaction.
                if (job.stage === "inference") {
                  yield* completeFitInference(tx, ctx.userId, {
                    id: job.id,
                    status,
                    result: jobResult,
                    message
                  })
                }

                const stage = asAttemptStage(job.stage)
                if (stage !== null && ctx.applicationId !== null) {
                  const attemptId = yield* ApplicationRepository.openAttempt(
                    tx,
                    ctx.applicationId,
                    stage
                  )
                  if (attemptId !== null) {
                    // The journal keeps evidence, not page bodies: a page can
                    // be hundreds of kilobytes and holds the user's answers.
                    const kept = job.stage === "reconcile"
                      ? reconcileKept ?? { verdict: "none" }
                      : attemptArtifacts(exit)
                    yield* ApplicationRepository.finishAttempt(
                      tx,
                      attemptId,
                      kept === null ? exit : { ...exit, artifacts: kept },
                      kept
                    )
                    // Предохранитель: серия одинаковых детерминированных отказов submit
                    // останавливает отправки аккаунта (попытка уже в журнале).
                    if (stage === "submit" && ctx.hhAccountId !== null && REPEATED_FAILURE_TAGS.includes(exit.tag)) {
                      const paused = yield* SubmitPacingRepository.recordRepeatedFailure(tx, ctx.hhAccountId)
                      if (paused) {
                        yield* Effect.logWarning(
                          `submit failed with the same error several times in a row (${exit.tag}); submits of the account are paused and will retry automatically`
                        )
                      }
                    }
                  }
                }

                if (appState !== null && ctx.applicationId !== null) {
                  const moved = yield* ApplicationRepository.transition(
                    tx,
                    ctx.userId,
                    ctx.applicationId,
                    appState,
                    {
                      from: transitionFrom(appState, job.stage),
                      patch: appPatch
                    }
                  )

                  // The reconcile explained the parked submit: close it so the
                  // queue and the application agree, and stop further reads.
                  // Only when the application really moved (a person may have
                  // skipped it meanwhile).
                  if (settle !== null && moved !== null) {
                    yield* QueueRepository.settleSubmit(tx, ctx.applicationId, settle)
                    yield* QueueRepository.cancelForApplication(tx, ctx.applicationId, [
                      "prepare",
                      "submit",
                      "session",
                      "inference"
                    ])
                  }
                }

                if (enqueue === "reconcile" && ctx.applicationId !== null) {
                  const application = yield* ApplicationRepository.findAny(tx, ctx.applicationId)
                  const target = application ? yield* targetFor(tx, application) : null
                  if (target !== null) {
                    yield* reconcileJob(tx, {
                      ...target,
                      sequence: yield* nextSequence(tx, target.applicationId, "reconcile")
                    })
                  }
                }

                return ok<Completed>({ status, accepted: true, message, advance: decided.advance })
              })
            )
            .pipe(Effect.mapError(toStorageError("runner.complete")))

          const { advance, ...result } = yield* unwrap(outcome)
          // Транзакция уже закоммичена: раннер увидит завершённую задачу.
          if (advance.length > 0 && options.advanceOnComplete !== false) yield* advanceLater(currentUser.userId, advance)
          return result
        })

      const revoke: QueueServiceShape["revoke"] = (input) =>
        Effect.gen(function*() {
          const revoked = yield* database
            .asUser(currentUser.userId, (tx) =>
              RunnerRepository.revoke(tx, input.runnerId)
            )
            .pipe(Effect.mapError(toStorageError("runner.revoke")))

          if (revoked) {
            yield* database
              .asOwner((tx) =>
                tx.execute(sql`delete from account_lease where holder = ${input.runnerId}`)
              )
              .pipe(Effect.mapError(toStorageError("runner.revoke")))
          }

          return { runnerId: input.runnerId as RunnerId, revoked }
        })

      return QueueService.of({
        stats,
        concurrency,
        jobs,
        search,
        register,
        leaseNext,
        heartbeat,
        complete,
        revoke
      })
    })
  ).pipe(Layer.provide(AutoApplyRunner.layerWith({ dailyApplyLimit: options.dailyApplyLimit })))
}
