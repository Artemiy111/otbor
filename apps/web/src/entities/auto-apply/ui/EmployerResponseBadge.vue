<script setup lang="ts">
import { computed, type Component } from "vue"
import { BadgeCheck, CalendarCheck, CircleX, Clock, Eye, EyeOff, Undo2, UserCheck } from "@lucide/vue"
import { Badge } from "@/shared/ui"
import { employerResponse } from "../status"

/**
 * Ответ работодателя на отклик — отдельный бейдж, не состояние отклика.
 *
 * Тон и слова берутся из `employerResponse`, иконка добавляет узнаваемость:
 * часы — работодатель ещё не открыл, календарь — приглашение, человечек —
 * собеседование, галочка — оффер, крест — отказ.
 */
const props = defineProps<{
  application: { readonly state: string; readonly hhStatus?: string | null }
}>()

const ICONS: Record<string, Component> = {
  RESPONSE: Clock,
  NOT_VIEWED: EyeOff,
  VIEWED: Eye,
  INVITATION: CalendarCheck,
  INTERVIEW: UserCheck,
  OFFER: BadgeCheck,
  DISCARD: CircleX,
  DISCARD_AFTER_INTERVIEW: CircleX,
  DISCARD_BY_APPLICANT: Undo2,
  HIDDEN: EyeOff
}

const response = computed(() => employerResponse(props.application))
const icon = computed(() => {
  const status = props.application.hhStatus
  return status === null || status === undefined ? undefined : ICONS[status]
})
</script>

<template>
  <Badge v-if="response" :variant="response.tone" :title="`Ответ работодателя: ${response.label}`" class="gap-1">
    <component :is="icon" v-if="icon" class="size-3 shrink-0" aria-hidden="true" />
    {{ response.label }}
  </Badge>
  <span v-else class="text-muted-foreground">—</span>
</template>
