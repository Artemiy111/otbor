import { describe, expect, mock, test } from "bun:test"
import type { ApplyFilterView } from "@otbor/contract"
import { settingsOf } from "./merge"

const stored = {
  source: "exact",
  hhAccountId: "account",
  resumeId: null,
  filter: {},
  autoMode: "off",
  dailyLimit: 200,
  batchSize: 20,
  sort: "priority",
  sortDirection: "desc",
  minPriority: 0,
  requireLetter: false,
  writeLetter: true,
  boosts: [],
  writingHarness: null,
  writingModel: null,
  writingEffort: null
} as unknown as ApplyFilterView

mock.module("@/shared/api", () => ({
  call: (run: (client: unknown) => unknown) => Promise.resolve(run({
    ApplyFilterGet: () => stored,
    ApplyFilterSet: (input: { writeLetter?: boolean }) => ({
      ...stored,
      writeLetter: input.writeLetter ?? stored.writeLetter
    })
  }))
}))

const { applyFilterApi } = await import("./api")

describe("сохранение настроек автооткликов", () => {
  test("выключенная генерация письма сохраняется и возвращается в форму", async () => {
    const saved = await applyFilterApi.saveAuto(
      { hhAccountId: "account" },
      { ...settingsOf(stored), writeLetter: false }
    )
    expect(settingsOf(saved).writeLetter).toBe(false)
  })
})
