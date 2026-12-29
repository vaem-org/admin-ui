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

<script setup lang="ts">
import type { Asset } from '~/types/Asset.js'
import type { DataTableHeader } from 'vuetify/framework'
import dayjs from 'dayjs'
import type { ComponentExposed } from 'vue-component-type-helpers'
import type { CItemList } from '#components'
import { useRouteQuery } from '@vueuse/router'
import { FetchError } from 'ofetch'
import { secondsToString } from '~/assets/secondsToString.js'

const api = useAPI()
const confirm = useConfirm()
const snackbarStore = useSnackbarStore()
const route = useRoute()

const itemsRef = useTemplateRef<ComponentExposed<typeof CItemList<Asset>>>('items')
const selected = ref<Asset[]>([])
const labels = useRouteQuery<string[]>('labels', [])

const filter = computed<Record<string, unknown> | undefined>(() => labels.value.length === 0
  ? undefined
  : {
      labels: {
        $all: labels.value,
      },
    },
)

const availableLabels = await api<string[]>('assets/distinct/labels')

const headers: DataTableHeader[] = [
  {
    title: 'Title',
    value: 'title',
    width: '35%',
    sortable: true,
    nowrap: true,
  },
  {
    title: 'Duration',
    value: 'duration',
    nowrap: true,
  },
  {
    title: 'Visibility',
    value: 'public',
    sortable: true,
    nowrap: true,
  },
  {
    title: 'Labels',
    value: 'labels',
    sortable: true,
  },
  {
    title: 'Status',
    value: 'progress',
    minWidth: '150px',
  },
  {
    title: 'Subtitles',
    value: 'subtitles',
    nowrap: true,
  },
  {
    title: 'Created',
    value: 'createdAt',
    nowrap: true,
    sortable: true,
  },
]

const infoDialog = ref(false)
const selectedItem = ref<Asset>()
const drawer = ref<boolean>()

const editSubtitleDialog = ref(false)
function editSubtitle(item: Asset) {
  selectedItem.value = item
  editSubtitleDialog.value = true
}

const previewDialog = ref(false)
function preview(item?: Asset) {
  if (!item) {
    return
  }

  selectedItem.value = item
  previewDialog.value = true
}

const downloadDialog = ref(false)
function download(item?: Asset) {
  if (!item) {
    return
  }

  selectedItem.value = item
  downloadDialog.value = true
}

const shareAssetDialog = ref(false)
function shareAsset(item?: Asset) {
  if (!item) {
    return
  }

  selectedItem.value = item
  shareAssetDialog.value = true
}

const embedDialog = ref(false)
async function embed(item?: Asset) {
  if (!item) {
    return
  }

  selectedItem.value = item

  if (!item.public) {
    if (await confirm('Embed asset', 'Asset is private. Do you want to set it to public?')) {
      await api(`assets/${item._id}`, {
        method: 'PUT',
        body: {
          public: true,
        },
      })
      await refreshNuxtData()
      selectedItem.value['public'] = true
    }
    else {
      return
    }
  }

  embedDialog.value = true
}

const { copy } = useClipboard()

async function copyStreamUrl(item: Asset) {
  const { stream } = await api<{
    stream: string
  }>(`assets/${item._id}/stream`)
  return copy(stream)
}

async function remove(items: Asset[]) {
  if (!(await confirm('Remove', `Are you sure you want to remove ${items.length > 1
    ? 'these assets'
    : `"${items[0]?.title}"`
  }?`))) {
    return
  }

  for (const { _id } of items) {
    await api(`assets/${_id}`, {
      method: 'DELETE',
    })
  }

  await refresh()
}

const exporting = ref(false)
async function exportItems() {
  if (!itemsRef.value) {
    return
  }

  exporting.value = true
  try {
    await itemsRef.value.exportItems('assets',
      ({
        _id,
        createdAt,
        title,
        labels,
        ffprobe,
        subtitles = {},
      }) => ({
        id: _id,
        createdAt: new Date(createdAt),
        title,
        labels: labels.join(', '),
        duration: ffprobe?.format?.duration,
        subtitles: Object.entries(subtitles)
          .filter(([, enabled]) => enabled)
          .map(([language]) => language)
          .join(', '),
      }),
    )
  }
  finally {
    exporting.value = false
  }
}

watch(selected, (value) => {
  if (value.length === 0) {
    navigateTo({
      name: 'assets',
      query: route.query,
    }, {
      replace: true,
    })
    drawer.value = false
  }
  else {
    navigateTo({
      name: 'assets-id',
      params: {
        id: value[0]!._id,
      },
      query: route.query,
    }, {
      replace: true,
    })
  }
})

function onSaved() {
  return refresh()
}

function progress(item: Asset) {
  const complete = ['processed', 'verified'].includes(item.state)
  return {
    modelValue: complete ? 100 : (item.job?.progress / item.ffprobe.format.duration * 100),
    color: item.state === 'verified' ? 'success' : 'info',
  }
}

function eta(item: Asset): string {
  if (['verified', 'completed'].includes(item.state)) {
    return ''
  }

  const { startedAt, progress } = item.job ?? {}
  const duration = item.ffprobe?.format?.duration ?? 0
  const eta = dayjs().add((dayjs().diff(startedAt, 'seconds') / progress) * (duration - progress), 'seconds')

  return eta.isValid() ? eta.format('HH:mm') : ''
}

function showInfo(item: Asset) {
  infoDialog.value = true
  selectedItem.value = item
  console.log(item)
}

const savingSubtitle = ref(false)
async function saveSubtitle({ webVtt, assetId, language }: {
  webVtt: string
  assetId: string
  language: string
}) {
  savingSubtitle.value = true
  try {
    await api(`assets/${assetId}/subtitles/${language}/${language}.vtt`, {
      method: 'PUT',
      body: webVtt,
      headers: {
        'content-type': 'text/vtt',
      },
    })
    editSubtitleDialog.value = false
  }
  catch (e) {
    const message = e instanceof FetchError
      ? e.response?._data?.message
      : undefined
    snackbarStore.setError(message ?? 'An error occurred')
  }
  savingSubtitle.value = false
}

let timer: ReturnType<typeof setTimeout> | undefined
async function onItems(items: Asset[]) {
  const hasProcessing = items.some(item => ['new', 'processing'].includes(item.state))
  if (timer) {
    clearTimeout(timer)
    timer = undefined
  }

  if (hasProcessing) {
    timer = setTimeout(() => {
      timer = undefined
      refresh(false)
    }, 60000)
  }
}

onUnmounted(() => {
  if (timer) {
    clearTimeout(timer)
  }
})

async function refresh(showLoader = true) {
  await itemsRef.value?.refresh?.(showLoader)
}

function duration(item: Asset): string {
  return secondsToString(item.ffprobe?.format?.duration ?? 0)
}

function onClickRow() {
  if (selected.value.length === 1) {
    drawer.value = true
  }
}
</script>

<template>
  <div class="d-flex flex-column flex-grow-1">
    <v-main>
      <div class="pa-4 pa-md-6">
        <c-item-list
          ref="items"
          v-model="selected"
          url="assets"
          title="Assets"
          subtitle="Manage encoded video assets, subtitles, and sharing."
          :headers="headers"
          :filter="filter"
          default-sort="-createdAt"
          :populate="['job']"
          @items="onItems"
          @click:row="onClickRow"
        >
          <template #headerActions>
            <v-btn
              variant="outlined"
              prepend-icon="mdi-export-variant"
              :loading="exporting"
              :disabled="exporting"
              @click="exportItems"
            >
              Export
            </v-btn>
          </template>
          <template #filters>
            <v-combobox
              v-model="labels"
              :items="availableLabels"
              label="Filter by labels"
              prepend-inner-icon="mdi-tag-multiple-outline"
              multiple
              chips
              closable-chips
              hide-details
              clearable
            />
          </template>
          <template #toolbar>
            <v-btn
              size="small"
              variant="tonal"
              color="primary"
              prepend-icon="mdi-play-circle-outline"
              :disabled="selected.length !== 1 || selected[0]?.state !== 'verified'"
              @click="preview(selected[0])"
            >
              Preview
            </v-btn>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-download-outline"
              :disabled="selected.length !== 1 || selected[0]?.state !== 'verified'"
              @click="download(selected[0])"
            >
              Download
            </v-btn>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-share-variant-outline"
              :disabled="selected.length !== 1 || selected[0]?.state !== 'verified'"
              @click="shareAsset(selected[0])"
            >
              Share
            </v-btn>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-code-tags"
              :disabled="selected.length !== 1 || selected[0]?.state !== 'verified'"
              @click="embed(selected[0])"
            >
              Embed
            </v-btn>
            <v-btn
              size="small"
              variant="tonal"
              color="error"
              prepend-icon="mdi-trash-can-outline"
              :disabled="selected.length === 0"
              @click="remove(selected)"
            >
              Remove
            </v-btn>
          </template>
          <template #contextMenu="{ item }">
            <v-list
              min-width="190"
              border
              rounded="lg"
            >
              <v-list-item
                v-if="Object.keys(item.subtitles ?? {}).length > 0"
                title="Edit subtitle"
                prepend-icon="mdi-subtitles-outline"
                @click="editSubtitle(item)"
              />
              <v-list-item
                title="Show info"
                prepend-icon="mdi-code-json"
                @click="showInfo(item)"
              />
              <v-list-item
                title="Copy stream URL"
                prepend-icon="mdi-link-variant"
                @click="copyStreamUrl(item)"
              />
              <v-list-item
                title="Copy ID"
                prepend-icon="mdi-identifier"
                @click="copy(item._id)"
              />
              <v-divider class="my-1" />
              <v-list-item
                title="Remove"
                prepend-icon="mdi-trash-can-outline"
                base-color="error"
                @click="remove([item])"
              />
            </v-list>
          </template>
          <template #[`item.title`]="{ value }">
            <span class="font-weight-medium">{{ value }}</span>
          </template>
          <template #[`item.duration`]="{ item }">
            <span class="tabular-nums text-medium-emphasis">{{ duration(item) }}</span>
          </template>
          <template #[`item.public`]="{ value }">
            <v-chip
              :color="value ? 'success' : undefined"
              :variant="value ? 'tonal' : 'outlined'"
              :prepend-icon="value ? 'mdi-earth' : 'mdi-lock-outline'"
              size="x-small"
            >
              {{ value ? 'Public' : 'Private' }}
            </v-chip>
          </template>
          <template #[`item.labels`]="{ value, item }">
            <div
              v-if="value?.length"
              class="d-flex flex-wrap ga-1 my-1"
            >
              <v-chip
                v-for="label of value"
                :key="`${item._id}-${label}`"
                size="x-small"
                variant="tonal"
                color="primary"
              >
                {{ label }}
              </v-chip>
            </div>
            <span
              v-else
              class="text-medium-emphasis"
            >—</span>
          </template>
          <template #[`item.subtitles`]="{ value }">
            <div
              v-if="Object.keys(value ?? {}).length > 0"
              class="d-flex flex-wrap ga-1"
            >
              <v-chip
                v-for="lang of Object.keys(value ?? {})"
                :key="lang"
                size="x-small"
                variant="tonal"
                class="text-uppercase font-weight-medium"
              >
                {{ lang }}
              </v-chip>
            </div>
            <span
              v-else
              class="text-medium-emphasis"
            >—</span>
          </template>
          <template #[`item.createdAt`]="{ value }">
            <span class="tabular-nums text-medium-emphasis">
              {{ dayjs(value).format('YYYY-MM-DD HH:mm') }}
            </span>
          </template>
          <template #[`item.progress`]="{ item }">
            <div
              v-if="item.state === 'verified'"
              class="d-flex align-center ga-1"
            >
              <v-chip
                color="success"
                variant="tonal"
                prepend-icon="mdi-check-circle-outline"
                size="x-small"
              >
                Verified
              </v-chip>
            </div>
            <div
              v-else
              class="d-flex flex-column ga-1"
              style="min-width: 120px;"
            >
              <div class="d-flex align-center justify-space-between text-caption">
                <span class="text-capitalize text-medium-emphasis">{{ item.state }}</span>
                <span
                  v-if="eta(item)"
                  class="tabular-nums text-medium-emphasis d-flex align-center ga-1"
                >
                  <v-icon
                    size="12"
                    icon="mdi-clock-outline"
                  />
                  {{ eta(item) }}
                </span>
              </div>
              <v-progress-linear
                v-bind="progress(item)"
                height="6"
                rounded="pill"
              />
            </div>
          </template>
        </c-item-list>
      </div>
    </v-main>

    <v-navigation-drawer
      v-model="drawer"
      location="end"
      border="s"
      width="480"
    >
      <nuxt-page
        @close="selected = []"
        @saved="onSaved"
      />
    </v-navigation-drawer>

    <v-dialog
      v-model="infoDialog"
      width="720"
    >
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between">
          <span>Asset Metadata</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            @click="infoDialog = false"
          />
        </v-card-title>
        <v-divider />
        <v-card-text
          class="overflow-y-auto"
          style="max-height: 70vh;"
        >
          <c-tree-view
            v-if="selectedItem"
            :value="selectedItem"
            class="py-2"
            :options="{ maxDepth: 1 }"
          />
        </v-card-text>
      </v-card>
    </v-dialog>
    <dialog-subtitle-edit
      v-model="editSubtitleDialog"
      :asset="selectedItem"
      :saving="savingSubtitle"
      @save="saveSubtitle"
    />
    <dialog-player
      v-if="selectedItem"
      v-model="previewDialog"
      :asset-id="selectedItem._id"
    />
    <dialog-download-asset
      v-if="selectedItem"
      v-model="downloadDialog"
      :item="selectedItem"
    />
    <dialog-share-asset
      v-if="selectedItem"
      v-model="shareAssetDialog"
      :item="selectedItem"
    />
    <dialog-embed-asset
      v-if="selectedItem"
      v-model="embedDialog"
      :item="selectedItem"
    />
  </div>
</template>
