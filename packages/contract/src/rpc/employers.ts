import { Schema } from "effect"
import { Rpc } from "effect/rpc"
import { EmployerBlacklistView } from "../enums.ts"
import { ApiError } from "../errors.ts"
import { EmployerId, HhAccountId } from "../ids.ts"
import { EmployerDetail, EmployerSummary } from "../models/index.ts"

export const EmployersList = Rpc.make("EmployersList", {
  payload: Schema.Struct({
    query: Schema.optional(Schema.String),
    limit: Schema.optional(Schema.Int),
    offset: Schema.optional(Schema.Int),
    /** The companies page toggle: `true` shows blacklisted employers. */
    includeBlacklisted: Schema.optional(Schema.Boolean),
    /** Overrides `includeBlacklisted` when set. */
    blacklistView: Schema.optional(EmployerBlacklistView),
    /** With `blacklistView = "account"`: only employers this hh account blocked. */
    blockedByAccountId: Schema.optional(HhAccountId),
    hhAccountId: Schema.optional(HhAccountId),
    /** Only employers this hh account has responded to. */
    respondedAccountId: Schema.optional(HhAccountId)
  }),
  success: Schema.Struct({
    items: Schema.Array(EmployerSummary),
    total: Schema.Int
  }),
  error: ApiError
})

export const EmployersGet = Rpc.make("EmployersGet", {
  payload: Schema.Struct({ id: EmployerId }),
  success: EmployerDetail,
  error: ApiError
})

/** Аккаунт, который уже откликался на вакансии этой компании. */
export const EmployerRespondedAccount = Schema.Struct({
  hhAccountId: HhAccountId,
  /** Метка аккаунта или имя владельца. */
  hhAccountName: Schema.NullOr(Schema.String),
  hhAccountColor: Schema.NullOr(Schema.String),
  /** Сколько вакансий компании этот аккаунт откликнул. */
  vacancies: Schema.Int,
  /** Последний статус отклика, который сообщил hh; null, если hh его ещё не назвал. */
  lastHhStatus: Schema.NullOr(Schema.String)
})

export type EmployerRespondedAccount = typeof EmployerRespondedAccount.Type

/**
 * История откликов компании для расширения: возле названия компании видно,
 * какими аккаунтами оператор уже откликался в неё, даже если у текущей
 * вакансии откликов ещё нет.
 */
export const EmployerLookupItem = Schema.Struct({
  externalId: Schema.String,
  name: Schema.String,
  accounts: Schema.Array(EmployerRespondedAccount)
})

export type EmployerLookupItem = typeof EmployerLookupItem.Type

/** История откликов по внешним id работодателей. Неизвестные id просто отсутствуют. */
export const EmployersLookup = Rpc.make("EmployersLookup", {
  payload: Schema.Struct({
    externalIds: Schema.Array(Schema.String)
  }),
  success: Schema.Array(EmployerLookupItem),
  error: ApiError
})
