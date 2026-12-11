import type { Preview } from "@storybook/vue3-vite"
import { withThemeByClassName } from "@storybook/addon-themes"
import "../src/app/styles/index.css"

/**
 * Тёмная тема включается классом `dark` на `<html>` — ровно как в приложении,
 * поэтому сторис показывают настоящие токены, а не отдельную палитру Storybook.
 */
const preview: Preview = {
  parameters: {
    layout: "centered",
    controls: {
      expanded: true,
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i
      }
    },
    backgrounds: { disable: true }
  },
  decorators: [
    withThemeByClassName({
      themes: { светлая: "", тёмная: "dark" },
      defaultTheme: "светлая"
    })
  ]
}

export default preview
