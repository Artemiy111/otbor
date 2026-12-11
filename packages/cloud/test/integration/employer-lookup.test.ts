/** Integration: история откликов компании для кружков в расширении. See README.md for how to run. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  addAccount,
  createTestDatabase,
  dropTestDatabase,
  employersLookup,
  integrationEnabled,
  migrateTestDatabase,
  seedApplication,
  seedTenant,
  seedVacancyForEmployer,
  serverUrl,
  testDatabaseUrl,
  unique
} from "./support/index.ts"

if (!integrationEnabled || serverUrl === null) {
  test("cloud integration suite is opt-in (OTBOR_TEST_DATABASE_URL)", () => {
    expect(integrationEnabled).toBe(false)
  })
} else {
  const base = serverUrl
  const previousDatabaseUrl = process.env.DATABASE_URL

  beforeAll(async () => {
    await createTestDatabase(base)
    await migrateTestDatabase(base)
    process.env.DATABASE_URL = testDatabaseUrl(base)
  }, 120_000)

  afterAll(async () => {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previousDatabaseUrl
    await dropTestDatabase(base)
  }, 60_000)

  describe("EmployersLookup: история откликов компании", () => {
    test("отдаёт аккаунты и число вакансий, не считает черновики и не течёт между пользователями", async () => {
      const mine = await seedTenant("el-mine")
      const second = await addAccount(mine.userId, "el-second")
      const other = await seedTenant("el-other")

      const companyExternalId = unique("emp")
      const first = await seedVacancyForEmployer({
        label: "el-first",
        title: "First vacancy",
        employerExternalId: companyExternalId,
        employerName: "Ромашка"
      })
      const secondVacancy = await seedVacancyForEmployer({
        label: "el-second",
        title: "Second vacancy",
        employerExternalId: companyExternalId,
        employerName: "Ромашка"
      })
      const empty = await seedVacancyForEmployer({
        label: "el-empty",
        title: "Empty company vacancy",
        employerExternalId: unique("emp-empty"),
        employerName: "Пустая компания"
      })

      // Первый аккаунт откликнулся на одну вакансию, второй — на две (одну из них повторно).
      await seedApplication({ userId: mine.userId, accountId: mine.accountId, vacancyId: first.vacancyId, state: "submitted" })
      await seedApplication({ userId: mine.userId, accountId: second, vacancyId: first.vacancyId, state: "submitted" })
      await seedApplication({ userId: mine.userId, accountId: second, vacancyId: secondVacancy.vacancyId, state: "submitted" })
      // Черновик не считается откликом.
      await seedApplication({ userId: mine.userId, accountId: mine.accountId, vacancyId: secondVacancy.vacancyId, state: "draft" })
      // Чужой отклик не должен просачиваться.
      await seedApplication({ userId: other.userId, accountId: other.accountId, vacancyId: first.vacancyId, state: "submitted" })

      const result = await employersLookup(mine.userId, [
        companyExternalId,
        empty.employerExternalId,
        "unknown-employer"
      ])

      expect(result).toHaveLength(1)
      expect(result[0]!.externalId).toBe(companyExternalId)
      expect(result[0]!.name).toBe("Ромашка")
      expect(result[0]!.accounts).toEqual([
        {
          hhAccountId: mine.accountId,
          hhAccountName: "el-mine",
          hhAccountColor: null,
          vacancies: 1,
          lastHhStatus: null
        },
        {
          hhAccountId: second,
          hhAccountName: "el-second",
          hhAccountColor: null,
          vacancies: 2,
          lastHhStatus: null
        }
      ])
    })
  })
}
