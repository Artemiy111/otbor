/**
 * Настройки откликов и браузера одного пользователя (`user_settings`).
 *
 * Нет строки - действуют значения по умолчанию, которые облако берёт из
 * окружения при старте. claim читает строку при каждой выдаче задачи, так что
 * правка из интерфейса действует сразу.
 */
import type { UserSettings } from "@otbor/contract"
import { sql, type SQL } from "drizzle-orm"
import { Effect } from "effect"
import type { Executor, RepoEffect } from "../db/Database.ts"

/** Значения по умолчанию, пока строки настроек нет. */
export const BUILTIN_SETTINGS: UserSettings = {
  accountBrowserConcurrency: 4,
  accountActingConcurrency: 1,
  submitIntervalSeconds: 75,
  submitJitterPercent: 50,
  submitHourlyLimit: null,
  runnerSlots: 6,
  formReadConcurrency: 2,
  formReadIntervalSeconds: 4,
  formReadJitterPercent: 100,
  formReadBlockedFactor: 3,
  analysisEnabled: true,
  disabledHarnesses: []
}

interface SettingsRow {
  readonly account_browser_concurrency: number
  readonly account_acting_concurrency: number
  readonly submit_interval_seconds: number
  readonly submit_jitter_percent: number
  readonly submit_hourly_limit: number | null
  readonly runner_slots: number
  readonly form_read_concurrency: number
  readonly form_read_interval_seconds: number
  readonly form_read_jitter_percent: number
  readonly form_read_blocked_factor: number
  readonly analysis_enabled: boolean
  readonly disabled_harnesses: ReadonlyArray<string> | null
  readonly updated_at: Date | string
}

const fromRow = (row: SettingsRow): UserSettings => ({
  accountBrowserConcurrency: Number(row.account_browser_concurrency),
  accountActingConcurrency: Number(row.account_acting_concurrency),
  submitIntervalSeconds: Number(row.submit_interval_seconds),
  submitJitterPercent: Number(row.submit_jitter_percent),
  submitHourlyLimit: row.submit_hourly_limit === null ? null : Number(row.submit_hourly_limit),
  runnerSlots: Number(row.runner_slots),
  formReadConcurrency: Number(row.form_read_concurrency),
  formReadIntervalSeconds: Number(row.form_read_interval_seconds),
  formReadJitterPercent: Number(row.form_read_jitter_percent),
  formReadBlockedFactor: Number(row.form_read_blocked_factor),
  analysisEnabled: row.analysis_enabled,
  disabledHarnesses: [...(row.disabled_harnesses ?? [])]
})

export interface StoredSettings {
  readonly settings: UserSettings
  readonly updatedAt: string
}

/** Сохранённая строка пользователя или `null`, если её нет. */
export const find = (tx: Executor, userId: string): RepoEffect<StoredSettings | null> =>
  tx
    .execute(sql`select * from user_settings where user_id = ${userId}`)
    .pipe(
      Effect.map((result) => {
        const row = result.rows[0] as unknown as SettingsRow | undefined
        return row === undefined
          ? null
          : { settings: fromRow(row), updatedAt: new Date(row.updated_at).toISOString() }
      })
    )

/** Действующие настройки: строка пользователя или `defaults`. */
export const effective = (
  tx: Executor,
  userId: string,
  defaults: UserSettings
): RepoEffect<UserSettings> =>
  find(tx, userId).pipe(Effect.map((stored) => stored?.settings ?? defaults))

/** Список id харнессов как `text[]`; пустой список - литерал `'{}'`. */
const harnessListSql = (ids: ReadonlyArray<string>): SQL =>
  ids.length === 0
    ? sql`'{}'::text[]`
    : sql`array[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::text[]`

/** Сохраняет все поля разом (upsert по пользователю). */
export const upsert = (
  tx: Executor,
  userId: string,
  value: UserSettings
): RepoEffect<StoredSettings> =>
  tx
    .execute(sql`
      insert into user_settings (
        user_id, account_browser_concurrency, account_acting_concurrency,
        submit_interval_seconds, submit_jitter_percent, submit_hourly_limit, runner_slots,
        form_read_concurrency, form_read_interval_seconds, form_read_jitter_percent,
        form_read_blocked_factor, analysis_enabled, disabled_harnesses
      ) values (
        ${userId}, ${value.accountBrowserConcurrency}, ${value.accountActingConcurrency},
        ${value.submitIntervalSeconds}, ${value.submitJitterPercent},
        ${value.submitHourlyLimit}::int, ${value.runnerSlots},
        ${value.formReadConcurrency}, ${value.formReadIntervalSeconds}, ${value.formReadJitterPercent},
        ${value.formReadBlockedFactor}, ${value.analysisEnabled},
        ${harnessListSql(value.disabledHarnesses)}
      )
      on conflict (user_id) do update set
        account_browser_concurrency = excluded.account_browser_concurrency,
        account_acting_concurrency = excluded.account_acting_concurrency,
        submit_interval_seconds = excluded.submit_interval_seconds,
        submit_jitter_percent = excluded.submit_jitter_percent,
        submit_hourly_limit = excluded.submit_hourly_limit,
        runner_slots = excluded.runner_slots,
        form_read_concurrency = excluded.form_read_concurrency,
        form_read_interval_seconds = excluded.form_read_interval_seconds,
        form_read_jitter_percent = excluded.form_read_jitter_percent,
        form_read_blocked_factor = excluded.form_read_blocked_factor,
        analysis_enabled = excluded.analysis_enabled,
        disabled_harnesses = excluded.disabled_harnesses
      returning *
    `)
    .pipe(
      Effect.map((result) => {
        const row = result.rows[0] as unknown as SettingsRow
        return { settings: fromRow(row), updatedAt: new Date(row.updated_at).toISOString() }
      })
    )
