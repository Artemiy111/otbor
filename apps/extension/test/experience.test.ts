import { describe, expect, test } from "bun:test"
import { experienceText } from "../src/experience.ts"

const vacancy = (experienceCode: string | null, analysisYearsMin: number | null = null) => ({
  experienceCode,
  analysisYearsMin
})

describe("опыт из текста вакансии", () => {
  test("hh не показал опыт — добавляем то, что сказано в тексте", () => {
    expect(experienceText(vacancy(null, 3))).toBe("от 3 лет")
    expect(experienceText(vacancy(null, 1))).toBe("от 1 года")
  })

  test("сказанное в тексте внутри плашки hh не повторяется", () => {
    expect(experienceText(vacancy("between3And6", 3))).toBeNull()
    expect(experienceText(vacancy("between3And6", 5))).toBeNull()
    expect(experienceText(vacancy("between1And3", 2))).toBeNull()
    expect(experienceText(vacancy("moreThan6", 6))).toBeNull()
  })

  test("текст спорит с hh — показываем, потому что это новая информация", () => {
    expect(experienceText(vacancy("between1And3", 5))).toBe("от 5 лет")
    expect(experienceText(vacancy("noExperience", 2))).toBe("от 2 лет")
  })

  test("пустой ответ модели ничего не добавляет", () => {
    expect(experienceText(vacancy(null))).toBeNull()
    expect(experienceText(vacancy(null, 0))).toBeNull()
    expect(experienceText(vacancy("between1And3"))).toBeNull()
  })

  test("неизвестный код hh не мешает показать текст", () => {
    expect(experienceText(vacancy("unexpected", 4))).toBe("от 4 лет")
  })
})
