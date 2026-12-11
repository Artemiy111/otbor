import type { Meta, StoryObj } from "@storybook/vue3-vite"
import { defaultHhAccountColor } from "@otbor/contract"
import AccountAvatar from "./AccountAvatar.vue"

/**
 * Кружок аккаунта — один компонент на все места приложения. Сторис показывает
 * шкалу размеров, автоматическую палитру по id, точку сессии и крайние имена.
 */
const meta = {
  title: "Аккаунты/Кружок аккаунта",
  component: AccountAvatar,
  parameters: { layout: "centered" },
  args: {
    name: "Артём Иванов",
    color: "#2f7de1",
    size: "md",
    session: null,
    labelled: true
  },
  argTypes: {
    size: { control: "inline-radio", options: ["xs", "sm", "md", "lg"] },
    session: { control: "inline-radio", options: [null, "online", "offline"] }
  }
} satisfies Meta<typeof AccountAvatar>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** Один шрифт-размер на шкалу: инициалы не «прыгают» при смене места. */
export const Sizes: Story = {
  render: (args) => ({
    components: { AccountAvatar },
    setup: () => ({ args }),
    template: `
      <div class="flex items-end gap-5">
        <div v-for="size in ['xs', 'sm', 'md', 'lg']" :key="size" class="flex flex-col items-center gap-2">
          <AccountAvatar v-bind="args" :size="size" />
          <span class="text-xs text-muted-foreground">{{ size }}</span>
        </div>
      </div>`
  })
}

/** Цвет по умолчанию выводится из id аккаунта — один и тот же всегда. */
export const AutomaticColors: Story = {
  render: () => ({
    components: { AccountAvatar },
    setup: () => ({
      accounts: ["account-alpha", "account-beta", "account-gamma", "account-delta", "account-epsilon", "account-zeta"].map(
        (id) => ({ id, color: defaultHhAccountColor(id) })
      )
    }),
    template: `
      <div class="flex flex-wrap gap-3">
        <AccountAvatar v-for="account in accounts" :key="account.id" :name="account.id" :color="account.color" size="lg" />
      </div>`
  })
}

/** Точка сессии: зелёная — вход на hh активен, красная — нет. */
export const Session: Story = {
  render: (args) => ({
    components: { AccountAvatar },
    setup: () => ({ args }),
    template: `
      <div class="flex items-end gap-6">
        <div class="flex flex-col items-center gap-2">
          <AccountAvatar v-bind="args" size="lg" session="online" />
          <span class="text-xs text-success">сессия активна</span>
        </div>
        <div class="flex flex-col items-center gap-2">
          <AccountAvatar v-bind="args" size="lg" session="offline" />
          <span class="text-xs text-danger">сессия не активна</span>
        </div>
      </div>`
  })
}

/** До двух инициалов; пустое имя — вопросительный знак, а не пустой круг. */
export const Names: Story = {
  render: () => ({
    components: { AccountAvatar },
    setup: () => ({
      names: ["Анна Кузнецова", "A", "Иван", "", "  ", "Мария-Луиза фон Штернберг"]
    }),
    template: `
      <div class="flex flex-wrap items-end gap-4">
        <div v-for="name in names" :key="name || 'empty'" class="flex w-24 flex-col items-center gap-2">
          <AccountAvatar :name="name" color="#5b6ee1" size="md" />
          <span class="text-center text-xs text-muted-foreground">{{ name || "—" }}</span>
        </div>
      </div>`
  })
}
