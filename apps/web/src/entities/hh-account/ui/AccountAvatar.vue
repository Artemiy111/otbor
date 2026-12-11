<script setup lang="ts">
import { computed } from "vue"
import { hhAccountInitials } from "@otbor/contract"

/**
 * Кружок аккаунта: до двух инициалов на цвете аккаунта.
 *
 * Один вид во всём приложении: чип в таблицах, карточка аккаунта, сводка.
 * Размер задаётся шкалой (`xs`–`lg`) или числом пикселей, шрифт и точка сессии
 * масштабируются вместе с ним, поэтому круг не ломается на нестандартном месте.
 */
const props = withDefaults(
  defineProps<{
    name: string
    color: string
    size?: "xs" | "sm" | "md" | "lg" | number
    /** Точка сессии hh: `online` — активна, `offline` — нет, `null` — не показывать. */
    session?: "online" | "offline" | null
    /** `false` — когда имя уже написано рядом и повторять его скринридеру не нужно. */
    labelled?: boolean
  }>(),
  { size: "md", session: null, labelled: true }
)

const SIZES = { xs: 20, sm: 28, md: 36, lg: 44 } as const

const px = computed(() => (typeof props.size === "number" ? props.size : SIZES[props.size]))
const fontPx = computed(() => Math.min(16, Math.max(9, Math.round(px.value * 0.38))))
const dotPx = computed(() => Math.max(8, Math.round(px.value * 0.28)))
const initials = computed(() => hhAccountInitials(props.name))
</script>

<template>
  <span class="relative inline-flex shrink-0">
    <span
      class="inline-flex select-none items-center justify-center rounded-full font-bold text-white ring-1 ring-black/10"
      :style="{ width: `${px}px`, height: `${px}px`, backgroundColor: color, fontSize: `${fontPx}px` }"
      :role="labelled ? 'img' : undefined"
      :aria-label="labelled ? name : undefined"
      :aria-hidden="labelled ? undefined : 'true'"
    >{{ initials }}</span>
    <span
      v-if="session"
      class="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-background"
      :class="session === 'online' ? 'bg-success' : 'bg-danger'"
      :style="{ width: `${dotPx}px`, height: `${dotPx}px` }"
      :title="session === 'online' ? 'Сессия hh активна' : 'Сессия hh не активна'"
      aria-hidden="true"
    />
  </span>
</template>
