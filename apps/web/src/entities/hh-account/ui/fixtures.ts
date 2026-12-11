import type { HhAccountId, HhAccountRecord, ResumeId, ResumeRecord } from "@otbor/contract"

/** Одна дата для всех фикстур: сторис не должны меняться от запуска к запуску. */
const AT = "2026-12-01T10:00:00.000Z"

export const accountFixture = (input: {
  readonly id: string
  readonly label: string
  readonly firstName?: string | null
  readonly lastName?: string | null
  readonly areaName?: string | null
  readonly color?: string | null
  readonly session?: "ok" | "expired" | null
  readonly isDefault?: boolean
}): HhAccountRecord => ({
  id: input.id as HhAccountId,
  label: input.label,
  isDefault: input.isDefault ?? false,
  sessionProfile: null,
  firstName: input.firstName ?? null,
  lastName: input.lastName ?? null,
  areaName: input.areaName ?? null,
  color: input.color ?? null,
  session:
    input.session === "ok" || input.session === "expired"
      ? { state: input.session, lastOkAt: AT, lastError: null, updatedAt: AT }
      : null,
  contacts: null,
  submitBlockedAt: null,
  submitBlockReason: null,
  submitBlockDetail: null,
  createdAt: AT,
  updatedAt: AT
})

export const resumeFixture = (input: {
  readonly id: string
  readonly accountId: string
  readonly title: string
  readonly active?: boolean
}): ResumeRecord => ({
  id: input.id as ResumeId,
  hhAccountId: input.accountId as HhAccountId,
  source: "hh",
  externalId: `hh-resume-${input.id}`,
  title: input.title,
  text: "",
  about: "",
  skills: [],
  experience: [],
  education: null,
  workFormats: [],
  salaryAmount: null,
  salaryCurrency: null,
  status: null,
  areaName: null,
  relocation: null,
  businessTripReadiness: null,
  travelTime: null,
  englishLevel: null,
  isActive: input.active ?? true,
  lastSeenAt: AT,
  createdAt: AT,
  updatedAt: AT
})
