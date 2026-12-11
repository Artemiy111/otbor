import type { Meta, StoryObj } from "@storybook/vue3-vite"
import AccountChip from "./AccountChip.vue"
import { accountFixture, resumeFixture } from "./fixtures"

const ARTEM = "0192f0c4-1000-7000-8000-000000000001"
const MARIA = "0192f0c4-1000-7000-8000-000000000002"

const accounts = [
  accountFixture({
    id: ARTEM,
    label: "Основной",
    firstName: "Артём",
    lastName: "Иванов",
    areaName: "Москва",
    color: "#2f7de1",
    isDefault: true,
    session: "ok"
  }),
  accountFixture({
    id: MARIA,
    label: "Второй",
    firstName: "Мария",
    lastName: "Петрова",
    areaName: "Санкт-Петербург",
    session: "expired"
  })
]

const resumes = [
  resumeFixture({ id: "0192f0c4-2000-7000-8000-000000000001", accountId: ARTEM, title: "Senior TypeScript разработчик" }),
  resumeFixture({ id: "0192f0c4-2000-7000-8000-000000000002", accountId: ARTEM, title: "Team lead" }),
  resumeFixture({ id: "0192f0c4-2000-7000-8000-000000000003", accountId: MARIA, title: "Product-менеджер" })
]

/**
 * Чип аккаунта: круг с инициалами, коды резюме и карточка при наведении.
 * Сторис показывает все состояния, которыми он отличается в таблицах.
 */
const meta = {
  title: "Аккаунты/Чип аккаунта",
  component: AccountChip,
  parameters: { layout: "centered" },
  args: {
    accountId: ARTEM,
    accounts,
    resumes,
    resumeIds: [resumes[0]!.id],
    showName: false
  },
  argTypes: {
    accountId: { control: "select", options: [ARTEM, MARIA, null] },
    resumeIds: { control: "object" },
    accounts: { control: false },
    resumes: { control: false }
  }
} satisfies Meta<typeof AccountChip>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** Два резюме аккаунта на одну вакансию: коды получают номер (T1, T2). */
export const TwoResumes: Story = {
  args: { resumeIds: [resumes[0]!.id, resumes[1]!.id] }
}

/** Резюме нет в загруженном списке: честный «?», а не пустая капсула. */
export const UnknownResume: Story = {
  args: { resumeIds: ["0192f0c4-2000-7000-8000-000000000099"] }
}

/** В настройках имя печатается рядом с кругом; в таблицах — только круг. */
export const WithName: Story = {
  args: { showName: true }
}

/** Без аккаунта чип не исчезает: на его месте прочерк, чтобы колонка не прыгала. */
export const NoAccount: Story = {
  args: { accountId: null, resumeIds: [] }
}

export const DifferentAccounts: Story = {
  render: () => ({
    components: { AccountChip },
    setup: () => ({
      rows: [
        { accountId: ARTEM, resumeIds: [resumes[0]!.id], accounts, resumes },
        { accountId: MARIA, resumeIds: [resumes[2]!.id], accounts, resumes }
      ]
    }),
    template: `
      <div class="flex flex-col gap-3">
        <AccountChip v-for="row in rows" :key="row.accountId" v-bind="row" />
      </div>`
  })
}

/** Наведите курсор: всплывает карточка с городом, сессией и резюме. */
export const HoverCard: Story = {
  args: { showName: false },
  parameters: {
    docs: {
      description: {
        story: "Наведите курсор на чип — появится карточка аккаунта с сессией hh и списком резюме."
      }
    }
  }
}
