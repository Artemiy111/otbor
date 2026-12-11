import type { Meta, StoryObj } from "@storybook/vue3-vite"
import HumanStatusBadge from "./HumanStatusBadge.vue"
import { humanStatus } from "../status"

/** Фиксированное «сейчас»: время повтора не зависит от запуска. */
const NOW = new Date(2026, 10, 10, 12, 0, 0)
const RETRY = new Date(2026, 10, 10, 14, 30, 0).toISOString()

const ROWS = [
  { key: "draft", status: humanStatus({ state: "draft" }, null, NOW) },
  { key: "preparing", status: humanStatus({ state: "preparing" }, null, NOW) },
  { key: "writing", status: humanStatus({ state: "preparing" }, "writing", NOW) },
  { key: "daily cap", status: humanStatus({ state: "preparing", blockedReason: "daily_cap", retryAt: RETRY }, null, NOW) },
  { key: "retry", status: humanStatus({ state: "preparing", blockedReason: "captcha", retryAt: RETRY }, null, NOW) },
  { key: "queued", status: humanStatus({ state: "queued" }, null, NOW) },
  { key: "submitting", status: humanStatus({ state: "submitting" }, null, NOW) },
  { key: "submitted", status: humanStatus({ state: "submitted" }, null, NOW) },
  { key: "skipped", status: humanStatus({ state: "skipped" }, null, NOW) },
  { key: "needs human", status: humanStatus({ state: "needs_human", blockedReason: "form_unreadable" }, null, NOW) },
  { key: "failed", status: humanStatus({ state: "failed", blockedReason: "submit_not_sent" }, null, NOW) }
]

/**
 * Наше состояние отклика: один бейдж и одна строка подробности. Тон и слова
 * приходят из `humanStatus`, поэтому список, карточка и сводка совпадают.
 */
const meta = {
  title: "Отклики/Состояние отклика",
  component: HumanStatusBadge,
  parameters: { layout: "centered" },
  args: { status: ROWS[7]!.status, showDetail: true }
} satisfies Meta<typeof HumanStatusBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** Все состояния сразу: тон показывает, нужен ли человек, идёт ли отправка или всё готово. */
export const AllStates: Story = {
  render: () => ({
    components: { HumanStatusBadge },
    setup: () => ({ rows: ROWS }),
    template: `
      <div class="grid grid-cols-[9rem_auto] items-start gap-x-6 gap-y-4">
        <template v-for="row in rows" :key="row.key">
          <code class="pt-0.5 text-xs text-muted-foreground">{{ row.key }}</code>
          <HumanStatusBadge :status="row.status" />
        </template>
      </div>`
  })
}

/** В таблицах подробность скрыта: остаётся только метка. */
export const Compact: Story = {
  args: { status: ROWS[9]!.status, showDetail: false }
}
