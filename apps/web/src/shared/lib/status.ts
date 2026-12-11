export type StatusTone = "success" | "info" | "warning" | "danger" | "neutral"

/*
 * Один тон на одно значение везде. Нейтральные (не перечислены): draft, skip,
 * skipped, unknown, off, idle - нормальный исход, а не сбой.
 */
const SUCCESS = new Set([
  "ok",
  "up",
  "match",
  "apply",
  "submitted",
  "done",
  "prepared",
  "clicked",
  "active",
  "included",
  "authorized"
])

const INFO = new Set([
  "preparing",
  "queued",
  "submitting",
  "pending",
  "leased",
  "running",
  "prepare",
  "submit",
  "reconcile",
  "session",
  "inference",
  "explore"
])

const WARNING = new Set([
  "degraded",
  "needs_human",
  "needs_reconcile",
  "form_changed",
  "rate_limited",
  "already_responded",
  "not_submitted",
  "cancelled",
  "stopped"
])

const DANGER = new Set([
  "reject",
  "failed",
  "dead",
  "auth_failed",
  "down",
  "blocked",
  "session_expired",
  "captcha",
  "ambiguous",
  "permanent",
  "site_rejected",
  "answer_rejected",
  "inference_failed",
  "transport",
  "resume_mismatch",
  "error"
])

/**
 * One presentation map for every status token the contract can return. Unknown
 * values fall through as the raw token, which keeps debugging honest while the
 * interface itself stays Russian.
 */
const LABELS: Record<string, string> = {
  ok: "Работает",
  up: "Доступна",
  degraded: "Сбои",
  down: "Недоступна",
  active: "Активна",
  included: "Включено",

  match: "Подходит",
  unknown: "Неясно",
  reject: "Отклонено",

  apply: "Откликаться",
  draft: "Черновик",
  skip: "Пропуск",

  preparing: "Готовится",
  queued: "В очереди",
  submitting: "Отправляется",
  submitted: "Отправлен",
  skipped: "Пропущен",
  needs_human: "Нужен человек",
  needs_reconcile: "Нужна сверка",
  failed: "Ошибка",
  pending: "Ожидает",
  leased: "Взят в работу",
  running: "Выполняется",
  done: "Готово",
  dead: "Исчерпан",
  cancelled: "Отменён",

  prepare: "Подготовка",
  submit: "Отправка",
  reconcile: "Сверка",
  session: "Сессия",
  inference: "Генерация",
  browser: "Браузер",

  prepared: "Подготовлено",
  clicked: "Нажато",
  not_submitted: "Не отправлено",
  already_responded: "Уже откликнулись",
  blocked: "Заблокировано",
  form_changed: "Форма изменилась",
  session_expired: "Сессия истекла",
  captcha: "Капча",
  rate_limited: "Ограничение запросов",
  transport: "Сеть",
  resume_mismatch: "Резюме не совпало",
  answer_rejected: "Ответ отклонён",
  site_rejected: "Сайт отклонил",
  inference_failed: "Генерация не удалась",
  permanent: "Постоянная ошибка",
  ambiguous: "Неоднозначно",

  explore: "Поиск",

  intern: "Стажёр",
  junior: "Джун",
  middle: "Мидл",
  senior: "Сеньор",
  staff: "Стафф",
  tech_lead: "Техлид",
  team_lead: "Тимлид",
  head: "Руководитель",

  devops: "DevOps",
  sre: "SRE",
  platform: "Платформа",
  backend: "Бэкенд",
  frontend: "Фронтенд",
  mobile: "Мобильная разработка",
  qa: "QA",
  analyst: "Аналитик",
  manager: "Менеджер",
  other: "Другое",

  remote: "Удалённо",
  hybrid: "Гибрид",
  office: "Офис",
  stopped: "Остановлен",
  error: "Ошибка",
  idle: "Не подключён",
  authorized: "Авторизован",
  auth_failed: "Ошибка авторизации",

  skill_match: "Совпадение навыков",
  salary: "Зарплата",
  freshness: "Свежесть",
  fit: "Соответствие",
  role_match: "Роль подходит",
  role_unknown: "Роль неясна",
  role_rejected: "Роль отклонена",
  blocked_hidden: "Скрыто",
  blocked_rejected: "Отбракована",
  blocked_applied: "Уже откликались",
  blocked_archived: "Архив",
  blocked_employer_cooldown: "Пауза работодателя",
  blocked_test: "Тест",
  blocked_salary: "Зарплата",
  blocked_work_format: "Формат работы",
  blocked_low_fit: "Низкое соответствие",
  blocked_keywords: "Ключевые слова",
  blocked_seniority: "Уровень",
  blocked_filter: "Не прошёл фильтр откликов",
  blocked_blacklist: "Работодатель в чёрном списке",
  seniority: "Уровень",
  manual: "Вручную"
}

export const statusLabel = (value: string): string => LABELS[value] ?? value

/** Original token, kept next to a Russian label for debugging. */
export const statusRaw = (value: string): string => value

/** One presentation map for every status token the contract can return. */
export const statusTone = (value: string): StatusTone => {
  if (SUCCESS.has(value)) return "success"
  if (INFO.has(value)) return "info"
  if (WARNING.has(value)) return "warning"
  if (DANGER.has(value)) return "danger"
  return "neutral"
}

export const seniorityLabel = (value: string): string => LABELS[value] ?? value

export const decisionReasonLabel = (value: string): string => LABELS[value] ?? value

export const presetKindLabel = (value: string): string =>
  value === "apply" ? "Отклики" : value === "explore" ? "Поиск" : value

export const workFormatLabel = (value: string): string => LABELS[value] ?? value

export const jobKindLabel = (value: string): string =>
  value === "inference" ? "Генерация" : value === "browser" ? "Браузер" : value

const JOB_STAGE_LABELS: Record<string, string> = {
  inference: "Генерация",
  prepare: "Подготовка",
  submit: "Отправка",
  reconcile: "Сверка",
  session: "Сессия",
  negotiations_sync: "Статусы откликов",
  resume_sync: "Резюме",
  form_read: "Чтение формы",
  letter_attach: "Письмо",
  chat_read: "Чаты",
  resume_bump: "Подъём резюме"
}

export const jobStageLabel = (value: string): string => JOB_STAGE_LABELS[value] ?? value

export const applicationStateLabel = (value: string): string => statusLabel(value)

/** Contacts and conversations use their own vocabularies, not queue tokens. */
const CONTACT_KIND_LABELS: Record<string, string> = {
  email: "Email",
  telegram: "Telegram",
  telegram_id: "Telegram ID",
  phone: "Телефон",
  hh_chat: "Чат hh",
  other: "Другое"
}

export const contactKindLabel = (value: string): string =>
  CONTACT_KIND_LABELS[value] ?? value

const CONTACT_SOURCE_LABELS: Record<string, string> = {
  hh_vacancy: "Вакансия hh",
  mail: "Почта",
  telegram: "Telegram",
  hh_chat: "Чат hh",
  manual: "Вручную"
}

export const contactSourceLabel = (value: string): string =>
  CONTACT_SOURCE_LABELS[value] ?? value

const CONVERSATION_CHANNEL_LABELS: Record<string, string> = {
  mail: "Почта",
  telegram: "Telegram",
  hh_chat: "Чат hh"
}

export const conversationChannelLabel = (value: string): string =>
  CONVERSATION_CHANNEL_LABELS[value] ?? value

const SCHEDULE_KIND_LABELS: Record<string, string> = {
  search: "Поиск hh",
  source: "Источник hh",
  vacancy_hydration: "Догрузка вакансий",
  employer_hydration: "Догрузка компаний",
  mail_sync: "Синхронизация почты",
  telegram_sync: "Синхронизация Telegram",
  hh_chat_sync: "Чаты hh",
  resume_sync: "Резюме hh",
  resume_bump: "Подъём резюме",
  evaluate: "Оценка вакансий",
  fit: "Оценка соответствия",
  analysis: "Анализ вакансий",
  apply: "Автоотклики"
}

export const scheduleKindLabel = (value: string): string =>
  SCHEDULE_KIND_LABELS[value] ?? value

/** hh's own negotiation states, as stored for imported applications. */
const HH_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  RESPONSE: { label: "Отправлен", tone: "info" },
  NOT_VIEWED: { label: "Не просмотрен", tone: "neutral" },
  VIEWED: { label: "Просмотрен", tone: "info" },
  INVITATION: { label: "Приглашение", tone: "success" },
  INTERVIEW: { label: "Собеседование", tone: "success" },
  OFFER: { label: "Оффер", tone: "success" },
  DISCARD: { label: "Отказ", tone: "danger" },
  DISCARD_BY_APPLICANT: { label: "Вы отказались", tone: "neutral" },
  DISCARD_AFTER_INTERVIEW: { label: "Отказ после собеседования", tone: "danger" },
  HIDDEN: { label: "Скрыт", tone: "neutral" }
}

/** What the operator should read about an application: hh's state when known, else ours. */
export const applicationStatus = (application: {
  readonly state: string
  readonly hhStatus?: string | null
}): { readonly label: string; readonly tone: StatusTone; readonly fromHh: boolean } => {
  const hh = application.hhStatus ? HH_STATUS[application.hhStatus] : undefined
  if (hh !== undefined) return { ...hh, fromHh: true }
  if (application.hhStatus) return { label: application.hhStatus, tone: "neutral", fromHh: true }
  return { label: statusLabel(application.state), tone: statusTone(application.state), fromHh: false }
}
