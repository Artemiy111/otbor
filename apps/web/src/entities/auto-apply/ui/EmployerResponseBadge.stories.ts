import type { Meta, StoryObj } from "@storybook/vue3-vite"
import EmployerResponseBadge from "./EmployerResponseBadge.vue"

/** Все состояния, которые hh отдаёт в переговорах по отклику. */
const STATUSES = [
  "RESPONSE",
  "NOT_VIEWED",
  "VIEWED",
  "INVITATION",
  "INTERVIEW",
  "OFFER",
  "DISCARD",
  "DISCARD_AFTER_INTERVIEW",
  "DISCARD_BY_APPLICANT",
  "HIDDEN"
] as const

/**
 * Ответ работодателя: отдельный бейдж с иконкой и тоном. Сторис — это и есть
 * дизайн-макет: все статусы рядом, светлая и тёмная темы переключаются тулбаром.
 */
const meta = {
  title: "Отклики/Ответ работодателя",
  component: EmployerResponseBadge,
  parameters: { layout: "centered" },
  args: { application: { state: "submitted", hhStatus: "VIEWED" } },
  argTypes: {
    application: { control: "object" }
  }
} satisfies Meta<typeof EmployerResponseBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** Один экран со всеми ответами hh: от «ещё не открыл» до оффера и отказа. */
export const AllResponses: Story = {
  render: () => ({
    components: { EmployerResponseBadge },
    setup: () => ({ statuses: STATUSES }),
    template: `
      <div class="grid grid-cols-[13rem_auto] items-center gap-x-6 gap-y-3">
        <template v-for="status in statuses" :key="status">
          <code class="text-xs text-muted-foreground">{{ status }}</code>
          <EmployerResponseBadge :application="{ state: 'submitted', hhStatus: status }" />
        </template>
      </div>`
  })
}

/** Новое состояние hh, которого ещё нет в словаре: показываем сырой код, не теряем его. */
export const UnknownStatus: Story = {
  args: { application: { state: "submitted", hhStatus: "SOMETHING_NEW" } }
}

/** Ответа ещё нет: прочерк, чтобы колонка не прыгала. */
export const NoResponse: Story = {
  args: { application: { state: "preparing", hhStatus: null } }
}

/** Отклик отправлен, работодатель молчит: ждёт просмотра. */
export const Waiting: Story = {
  args: { application: { state: "submitted", hhStatus: "RESPONSE" } }
}
