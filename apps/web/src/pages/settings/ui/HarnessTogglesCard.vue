<script setup lang="ts">
import { computed } from "vue"
import { useMutation, useQuery, useQueryCache } from "@pinia/colada"
import type { SettingsView, UserSettings } from "@otbor/contract"
import { applicationKeys } from "@/entities/application"
import { settingsApi, settingsKeys } from "@/entities/settings"
import { useHarnessCatalog } from "@/features/harness-catalog"
import { describeError } from "@/shared/lib"
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, useToast } from "@/shared/ui"

/**
 * Включение и выключение интеграций с харнесами. Отключённый харнес исчезает из
 * выбора писателя на всех формах; его каталог продолжает обновляться, поэтому
 * включение обратно не ждёт нового опроса раннера.
 */
const queryCache = useQueryCache()
const query = useQuery({ key: () => settingsKeys.get(), query: () => settingsApi.get() })
const view = computed(() => query.data.value)
const { catalog } = useHarnessCatalog()
const toast = useToast()

const harnesses = computed(() => catalog.value?.harnesses ?? [])
const disabled = computed(() => new Set(view.value?.settings.disabledHarnesses ?? []))

const mutation = useMutation<SettingsView, UserSettings>({
  mutation: (input) => settingsApi.update(input)
})

const toggle = async (id: string, enabled: boolean) => {
  const current = view.value
  if (current === undefined) return
  const next = enabled
    ? current.settings.disabledHarnesses.filter((item) => item !== id)
    : [...new Set([...current.settings.disabledHarnesses, id])]
  try {
    await mutation.mutateAsync({ ...current.settings, disabledHarnesses: next })
    await queryCache.invalidateQueries({ key: applicationKeys.agentCatalog })
    toast.success(enabled ? "Интеграция включена" : "Интеграция выключена")
  } catch (cause) {
    toast.error("Не удалось сохранить", { description: describeError(cause) })
  } finally {
    await queryCache.invalidateQueries({ key: settingsKeys.all })
  }
}
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle>Интеграции с харнесами</CardTitle>
      <CardDescription>
        Отключённый харнес нельзя выбрать писателем писем и ответов. Уже сохранённый выбор
        остаётся в настройках, но возвращается в работу, когда интеграцию включат снова.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-3">
      <p v-if="harnesses.length === 0" class="text-sm text-muted-foreground">
        Раннер ещё не присылал каталог агентов.
      </p>
      <div v-for="harness in harnesses" :key="harness.id" class="flex items-start gap-3">
        <input
          :id="`harness-${harness.id}`"
          type="checkbox"
          class="mt-0.5 size-4"
          :checked="!disabled.has(harness.id)"
          :disabled="!view || mutation.isLoading.value"
          @change="toggle(harness.id, ($event.target as HTMLInputElement).checked)"
        />
        <div class="min-w-0 flex-1">
          <label :for="`harness-${harness.id}`" class="flex flex-wrap items-center gap-2 text-sm font-medium">
            {{ harness.name }}
            <Badge v-if="!harness.available" variant="warning">{{ harness.error ?? "недоступен" }}</Badge>
            <span class="text-xs font-normal text-muted-foreground">{{ harness.models.length }} моделей</span>
          </label>
          <p class="text-xs text-muted-foreground">
            id: <code>{{ harness.id }}</code>
          </p>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
