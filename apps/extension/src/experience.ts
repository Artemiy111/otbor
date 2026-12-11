import type { VacancySummary } from "@otbor/contract"

/**
 * Опыт из текста вакансии, которого нет в плашке hh.
 *
 * hh сам показывает требуемый опыт в карточке поиска (`vacancy-serp__vacancy-work-experience-*`),
 * поэтому поле hh здесь не выводится и не дублируется. Модель читает описание и отвечает
 * минимальным стажем (0 — «в тексте не сказано»); значение показывается, только если оно
 * выходит за границы того, что уже сказал hh, — иначе это повтор.
 */
const HH_BUCKETS: Record<string, readonly [number, number]> = {
  noexperience: [0, 0],
  between1and3: [1, 3],
  between3and6: [3, 6],
  morethan6: [6, Number.POSITIVE_INFINITY]
}

/** «от 1 года», «от 2 лет»: после «от» — родительный падеж. */
const yearsText = (years: number): string =>
  years % 10 === 1 && years % 100 !== 11 ? `${years} года` : `${years} лет`

export const experienceText = (
  vacancy: Pick<VacancySummary, "experienceCode" | "analysisYearsMin">
): string | null => {
  const years = vacancy.analysisYearsMin ?? null
  if (years === null || !Number.isFinite(years)) return null
  const minimum = Math.round(years)
  // У модели 0 значит «в тексте не сказано», а не «опыт не нужен».
  if (minimum <= 0) return null
  const code = vacancy.experienceCode ?? null
  const bucket = code === null ? undefined : HH_BUCKETS[code.toLowerCase()]
  if (bucket !== undefined && minimum >= bucket[0] && minimum <= bucket[1]) return null
  return `от ${yearsText(minimum)}`
}
