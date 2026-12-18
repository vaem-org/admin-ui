<!--
  - VAEM - Asset manager
  - Copyright (C) 2026  Wouter van de Molengraft
  -
  - This program is free software: you can redistribute it and/or modify
  - it under the terms of the GNU General Public License as published by
  - the Free Software Foundation, either version 3 of the License, or
  - (at your option) any later version.
  -
  - This program is distributed in the hope that it will be useful,
  - but WITHOUT ANY WARRANTY; without even the implied warranty of
  - MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  - GNU General Public License for more details.
  -
  - You should have received a copy of the GNU General Public License
  - along with this program.  If not, see <https://www.gnu.org/licenses/>.
  -->
<script setup lang="ts" generic="T extends Item">
import type { DataTableHeader } from 'vuetify/framework'
import type { Item } from '~/types/Item.js'
import { useRouteQuery } from '@vueuse/router'
import dayjs from 'dayjs'

const props = withDefaults(defineProps<{
  headers: DataTableHeader[]
  url: string
  title?: string
  subtitle?: string
  populate?: string[]
  filter?: Record<string, unknown>
  defaultSort?: string
}>(), {
  populate: () => [],
})

const model = defineModel<T[]>({
  required: true,
})

const slots = defineSlots<{
  contextMenu: [{ item: T }]
  filters: []
  headerActions: []
  toolbar: []
}>()

const emit = defineEmits<{
  'click:row': [Event, { item: T }]
  'items': [T[]]
}>()

defineExpose({
  refresh: refreshItems,
  exportItems,
})

const api = useAPI()

const search = useRouteQuery<string>('q', '')

const sortBy = useRouteQuery<string>('sortBy', props.defaultSort)

const showFilters = ref(false)
const itemsPerPage = useRouteQuery('itemsPerPage', 10, {
  transform: Number,
})
const page = useRouteQuery('page', 1, {
  transform: Number,
})

watch(() => props.filter, (value) => {
  showFilters.value = value !== undefined
}, {
  immediate: true,
})

type SortColumn = { key: string, order: 'asc' | 'desc' }
const internalSortBy = computed<SortColumn[]>({
  set(value: SortColumn[]) {
    sortBy.value = (value[0]?.order === 'desc' ? '-' : '')
      + value[0]?.key
  },
  get(): SortColumn[] {
    if (!sortBy.value) {
      return []
    }

    return [
      {
        key: sortBy.value.startsWith('-')
          ? sortBy.value.substring(1)
          : sortBy.value,
        order: sortBy.value.startsWith('-')
          ? 'desc'
          : 'asc',
      },
    ]
  },
})

const modifiedHeaders = computed<DataTableHeader[]>(() => {
  return !slots.contextMenu
    ? props.headers
    : [
        ...props.headers,
        { title: '', value: 'contextMenu', sortable: false, align: 'end', width: 48 },
      ]
})

const queryParams = computed(() => {
  return {
    page: page.value,
    per_page: itemsPerPage.value,
    sort: sortBy.value,
    q: search.value,
    populate: props.populate.length > 0 ? props.populate.join(',') : undefined,
    filter: JSON.stringify({
      ...props.filter,
      deleted: {
        $ne: true,
      },
    }),
  }
})

const { data, status, refresh } = await useAsyncData<{
  items: T[]
  total: number
}>(() => props.url, async () => {
  const response = await api.raw<T[]>(props.url, {
    query: queryParams.value,
  })

  return {
    items: response._data ?? [],
    total: parseInt(response.headers.get('x-total') ?? '0'),
  }
}, {
  default: () => ({
    items: [],
    total: 0,
  }),
  lazy: true,
})

const selected = computed<string[]>({
  set(value: string[]) {
    const byId = Object.fromEntries(
      data.value.items
        .map((item: T) => [item._id, item]),
    )
    model.value = value.map(_id => byId[_id] as T)
  },
  get() {
    return model.value.map(({ _id }) => _id)
  },
})

watch(data, (value) => {
  emit('items', value.items)
})

watch([sortBy, page, itemsPerPage, () => props.filter], () => refresh())

watchDebounced(search, () => refresh(), {
  debounce: 300,
  deep: true,
})

function clickRow(event: Event, { item }: { item: T }) {
  if (!model.value.some(({ _id }) => _id === item._id)) {
    model.value = [item]
  }
  emit('click:row', event, { item })
}

function onContextMenu(item: T) {
  if (!model.value.some(({ _id }) => _id === item._id)) {
    model.value = [item]
  }
}

const showLoader = ref(true)
async function refreshItems(_showLoader: boolean = true) {
  showLoader.value = _showLoader
  await refresh()
  showLoader.value = _showLoader
  const currentItems: Record<string, T> = Object.fromEntries(
    data.value.items.map(item => [item._id, item]),
  )
  model.value = model.value
    .filter(({ _id }) => currentItems[_id])
    .map(({ _id }) => currentItems[_id] as T)
}

/**
   * Export items
   * @param filenamePrefix the prefix of the filename
   * @param [itemModifier] optionally convert items using this function
   */
async function exportItems(filenamePrefix: string,
  itemModifier: (item: T) => Record<string, unknown> = item => item,
) {
  let items: Record<string, unknown>[] = []
  let page = 0
  let total = 0
  do {
    const response = await api.raw<T[]>(props.url, {
      query: {
        ...queryParams.value,
        page,
        per_page: 500,
      },
    })
    if (total === 0) {
      total = parseInt(response.headers.get('x-total') ?? '0')
    }

    items = items.concat(response._data?.map?.(itemModifier) ?? [])
    page++
  } while (items.length < total)

  const {
    utils,
    writeFileXLSX,
  } = await import('xlsx')
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, utils.json_to_sheet(items), 'assets')

  writeFileXLSX(workbook, `${filenamePrefix}-${dayjs().format('YYYY-MM-DD')}.xlsx`, {
    cellDates: true,
  })
}
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <div
      v-if="title || slots.headerActions"
      class="d-flex flex-wrap align-center justify-space-between ga-3"
    >
      <div>
        <div class="d-flex align-center ga-3">
          <h1
            v-if="title"
            class="text-h5 font-weight-bold"
            style="letter-spacing: -0.02em;"
          >
            {{ title }}
          </h1>
          <v-chip
            size="small"
            variant="tonal"
            color="primary"
            class="tabular-nums font-weight-medium"
          >
            {{ data.total }}
          </v-chip>
        </div>
        <p
          v-if="subtitle"
          class="text-body-2 text-medium-emphasis mt-1 mb-0"
        >
          {{ subtitle }}
        </p>
      </div>
      <div
        v-if="slots.headerActions"
        class="d-flex flex-wrap align-center ga-2"
      >
        <slot name="headerActions" />
      </div>
    </div>

    <v-card class="overflow-hidden">
      <div class="d-flex flex-wrap align-center justify-space-between ga-3 pa-3 border-b">
        <div class="d-flex flex-wrap align-center ga-2">
          <slot name="toolbar" />
          <v-chip
            color="primary"
            variant="tonal"
            closable
            class="tabular-nums font-weight-medium selection-chip"
            :class="{ 'selection-chip--hidden': model.length === 0 }"
            :aria-hidden="model.length === 0"
            @click:close="model = []"
          >
            {{ model.length }} selected
          </v-chip>
        </div>

        <div class="d-flex align-center justify-end ga-2 flex-grow-1 flex-sm-grow-0 ms-auto">
          <v-text-field
            v-model="search"
            prepend-inner-icon="mdi-magnify"
            placeholder="Search…"
            clearable
            hide-details
            style="min-width: 220px; max-width: 300px;"
            class="flex-grow-1"
          />
          <v-btn
            v-if="slots.filters"
            :color="showFilters || filter ? 'primary' : undefined"
            :variant="showFilters || filter ? 'tonal' : 'outlined'"
            icon="mdi-filter-variant"
            size="small"
            density="comfortable"
            title="Toggle filters"
            @click="showFilters = !showFilters"
          />
          <v-btn
            icon="mdi-refresh"
            variant="text"
            size="small"
            density="comfortable"
            :loading="status === 'pending' && showLoader"
            title="Refresh"
            @click="refreshItems()"
          />
        </div>
      </div>

      <v-expand-transition>
        <div
          v-if="showFilters"
          class="px-4 py-3 border-b bg-surface-light"
        >
          <slot name="filters" />
        </div>
      </v-expand-transition>

      <v-data-table-server
        v-model="selected"
        v-model:page="page"
        v-model:items-per-page="itemsPerPage"
        v-model:sort-by="internalSortBy"
        :headers="modifiedHeaders"
        :items="data.items"
        :items-length="data.total"
        show-select
        must-sort
        item-value="_id"
        :loading="status === 'pending' && showLoader"
        :mobile-breakpoint="0"
        class="vaem-data-table"
        @click:row="clickRow"
      >
        <template
          v-for="(_, name) in slots"
          #[name]="slotData"
        >
          <!-- @vue-expect-error type of name is any here -->
          <slot
            v-if="name !== 'default'"
            :name="name"
            v-bind="slotData ?? {}"
          />
        </template>
        <template #[`item.contextMenu`]="{ item }">
          <v-menu
            location="bottom end"
            @update:model-value="onContextMenu(item)"
          >
            <template #activator="{ props: activatorProps }">
              <v-btn
                variant="text"
                icon="mdi-dots-vertical"
                size="small"
                density="comfortable"
                v-bind="activatorProps"
                @click.stop
              />
            </template>
            <slot
              name="contextMenu"
              v-bind="{ item }"
            />
          </v-menu>
        </template>
      </v-data-table-server>
    </v-card>
  </div>
</template>

<style scoped lang="scss">
.selection-chip {
  min-width: 112px;
  justify-content: center;
  transition: opacity 150ms ease, visibility 150ms ease;

  &--hidden {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }
}
</style>
