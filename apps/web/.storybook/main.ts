import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import type { StorybookConfig } from "@storybook/vue3-vite"

const srcRoot = fileURLToPath(new URL("../src", import.meta.url))

/**
 * Storybook смотрит на те же исходники, стили и алиасы, что и приложение.
 * Адреса API пустые: сторис рисуют виджеты, но не ходят в сеть.
 */
const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
    "@storybook/addon-themes"
  ],
  framework: {
    name: "@storybook/vue3-vite",
    options: {}
  },
  async viteFinal(viteConfig) {
    viteConfig.plugins = [...(viteConfig.plugins ?? []), tailwindcss()]
    viteConfig.resolve = {
      ...viteConfig.resolve,
      alias: {
        ...(viteConfig.resolve?.alias as Record<string, string> | undefined),
        "@": srcRoot
      }
    }
    viteConfig.define = {
      ...viteConfig.define,
      __OTBOR_API_URL__: JSON.stringify(""),
      __OTBOR_OTLP_URL__: JSON.stringify("")
    }
    return viteConfig
  }
}

export default config
