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
import { VaemPlayer } from '@vaem/player'
import { type Cue, type TreeNode, WebVTTParser, WebVTTSerializer } from 'webvtt-parser'

import type { Asset } from '~/types/Asset.js'
import { languages } from '~/assets/languages.js'
import type { StreamInfo } from '~/types/StreamInfo.js'
import type { DataTableHeader, SubmitEventPromise } from 'vuetify/framework'
import { VTextField } from 'vuetify/components'
import { secondsToString } from '~/assets/secondsToString.js'
import { stringToSeconds } from '~/assets/stringToSeconds.js'

const model = defineModel<boolean>({
  required: true,
})

const props = defineProps<{
  url?: string
  title?: string
  asset?: Asset
  saving?: boolean
}>()

const emit = defineEmits<{
  save: [{
    webVtt: string
    assetId: string
    language: string
  }]
}>()

const api = useAPI()
const snackbarStore = useSnackbarStore()
const { xs } = useDisplay()

const videoRef = useTemplateRef<InstanceType<typeof VaemPlayer>>('video')
const tableRef = useTemplateRef('table')
const cuesContainerRef = useTemplateRef<HTMLElement>('cuesContainer')
const language = ref<string | undefined>(languages[0])
const assetId = ref<string | null>(props.asset?._id ?? null)
const stream = ref<StreamInfo>()
const cues = ref<Cue[]>([])
const delay = ref<string>('')
const factor = ref<number>(1)
const sourceFramerate = ref<number>(25)
const destinationFramerate = ref<number>(25)
const frameRates = [
  23.976,
  24,
  25,
  29.97,
  30,
]
const valid = ref(false)
const loading = ref(false)
type SpeedAdjustment = 'framerate' | 'factor' | 'manual'
const speedAdjustment = ref<SpeedAdjustment>()
const speedAdjustmentItems: { title: string, value: SpeedAdjustment | null }[] = [
  { title: 'None', value: null },
  { title: 'Change framerate', value: 'framerate' },
  { title: 'By a factor', value: 'factor' },
  { title: 'Manually', value: 'manual' },
]

const deleteLines = ref<number[]>([])
type ManualItem = {
  index: number
  destination: string
}
const manual = ref<[ManualItem, ManualItem]>([
  {
    index: 0,
    destination: '00:00:00.00',
  },
  {
    index: 0,
    destination: '00:00:00.00',
  },
])

const webVtt = ref('')
const HIGHLIGHT_MATCH = 'subtitle-search-match'
const HIGHLIGHT_CURRENT = 'subtitle-search-current'
const supportsCustomHighlight = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'

const search = ref<string | null>('')
const normalizedSearch = computed(() => (search.value ?? '').trim().toLowerCase())
const activeMatchPosition = ref(0)

const cueHeaders: DataTableHeader[] = [
  { title: 'Start', value: 'cue.startTime' },
  { title: 'End', value: 'cue.endTime' },
  { title: 'Text', value: 'cue.text' },
  { value: 'actions' },
]

const modifiedCues = computed(() => {
  let _delay = stringToSeconds(delay.value)
  if (Number.isNaN(_delay)) {
    _delay = 0
  }

  let _factor = 1
  if (speedAdjustment.value === 'framerate') {
    _factor = (sourceFramerate.value / destinationFramerate.value)
  }
  else if (speedAdjustment.value === 'factor') {
    _factor = factor.value
  }
  else if (speedAdjustment.value === 'manual') {
    const s1 = cues.value[manual.value[0].index]?.startTime ?? 0
    const s2 = cues.value[manual.value[1].index]?.startTime ?? 1

    const d1 = stringToSeconds(manual.value[0].destination) || s1
    const d2 = stringToSeconds(manual.value[1].destination) || s2

    _factor = (d1 - d2) / (s1 - s2)
    _delay = d1 - s1 * (d1 - d2) / (s1 - s2)
  }

  return cues.value
    .map(({
      startTime,
      endTime,
      ...cue
    }) => {
      return {
        ...cue,
        startTime: Math.max(0, startTime * _factor + _delay),
        endTime: Math.max(0, endTime * _factor + _delay),
      }
    })
})

const textTracks = computed(() => {
  return [
    {
      src: URL.createObjectURL(new Blob([
        webVtt.value,
      ])),
      default: true,
      srclang: 'nl',
    },
  ]
})

const subtitleUrl = computed(() => {
  if (!props.asset || props.url) {
    return props.url
  }

  return language.value
    ? stream.value?.subtitles?.[language.value]
    : undefined
})

const availableLanguages = computed(() => {
  return props.asset
    ? Object.entries(props.asset.subtitles ?? {})
        .filter(([, enabled]) => enabled)
        .map(([language]) => language)
    : languages
})

watch(model, (value) => {
  if (!value) {
    clearHighlights()
    return
  }

  delay.value = ''
  speedAdjustment.value = undefined
  factor.value = 1
  sourceFramerate.value = 25
  destinationFramerate.value = 25
  search.value = ''
  activeMatchPosition.value = 0
  updateSubtitle()
}, {
  immediate: true,
})

const selectedAssetId = computed(() => props.asset?._id ?? assetId.value)

watch(selectedAssetId, async (value) => {
  stream.value = value
    ? await api<StreamInfo>(`assets/${value}/stream`)
    : undefined
}, {
  immediate: true,
})

watch(subtitleUrl, () => {
  return updateSubtitle()
}, {
  immediate: true,
})

watch(availableLanguages, (languages) => {
  if (!language.value || !languages.includes(language.value)) {
    language.value = languages[0]
  }
}, {
  immediate: true,
})

watch(delay, () => {
  // return updateSubtitle()
})

watchDebounced([modifiedCues, deleteLines], () => {
  updateWebVtt()
}, {
  debounce: 500,
})

function navigate(_event: Event, data: { item: { cue: Cue }, index: number }) {
  const seekTime = Math.max(0, data.item.cue.startTime - 2)
  videoRef.value?.seek?.(seekTime)
}

async function updateSubtitle() {
  if (!subtitleUrl.value) {
    return
  }

  loading.value = true
  cues.value = []

  // remove <c> nodes
  const cleanup = (nodes: TreeNode[]): TreeNode[] => {
    return nodes.flatMap(node => node.type === 'object' && node.name === 'c'
      ? node.children
      : [
          {
            ...node,
            ...(node.type === 'object' && node.name !== 'ruby')
              ? {
                  children: cleanup(node.children),
                }
              : {},
          } satisfies TreeNode,
        ])
  }

  const parser = new WebVTTParser()
  try {
    const vtt = await api<Blob>(subtitleUrl.value, {
      redirect: 'follow',
      responseType: 'blob',
    })

    const tree = parser.parse(await vtt.text())
    cues.value = tree.cues.map(({ text, tree, ...cue }, index) => ({
      ...cue,
      id: index.toString(),
      text: (text ?? '').replace(/<c.*?>|<\/c>/g, ''),
      tree: {
        children: cleanup(tree.children),
      },
    }))
  }
  catch (e) {
    console.error(e)
    snackbarStore.setError('An error occurred trying to open subtitle file')
  }

  if (cues.value[0]) {
    manual.value[0].destination = secondsToString(cues.value[0].startTime)
  }

  const lastIndex = cues.value.length - 1
  manual.value[1].destination = secondsToString(cues.value[lastIndex]?.startTime ?? 0)
  manual.value[1].index = lastIndex
  loading.value = false
  updateWebVtt()
}

async function submit(validate: SubmitEventPromise) {
  const assetId1 = props.asset?._id ?? assetId.value

  if (!(await validate).valid || !assetId1) {
    return
  }

  emit('save', {
    webVtt: webVtt.value,
    assetId: assetId1,
    language: language.value ?? 'en',
  })
}

function deleteLine(index: number) {
  deleteLines.value = [
    ...deleteLines.value,
    index,
  ]
}

function undeleteLine(index: number) {
  deleteLines.value = deleteLines.value.filter(v => v !== index)
}

function updateWebVtt() {
  const serializer = new WebVTTSerializer()
  webVtt.value = serializer.serialize(modifiedCues.value
    .filter((_, index) => !deleteLines.value.includes(index)),
  )
}

const matchingIndices = computed<number[]>(() => {
  const query = normalizedSearch.value
  if (!query) {
    return []
  }

  const indices: number[] = []
  modifiedCues.value.forEach((cue, index) => {
    if ((cue.text ?? '').toLowerCase().includes(query)) {
      indices.push(index)
    }
  })
  return indices
})

const matchingIndexSet = computed(() => new Set(matchingIndices.value))

const currentMatchRowIndex = computed<number | undefined>(() => {
  return matchingIndices.value[activeMatchPosition.value]
})

function scrollToCurrentMatch() {
  const rowIndex = currentMatchRowIndex.value
  if (rowIndex === undefined) {
    return
  }

  tableRef.value?.scrollToIndex(rowIndex, 'center')
}

function scrollToTop() {
  if (rows.value.length === 0) {
    return
  }

  tableRef.value?.scrollToIndex(0, 'start')
}

function scrollToBottom() {
  if (rows.value.length === 0) {
    return
  }

  tableRef.value?.scrollToIndex(rows.value.length - 1, 'end')
}

function nextMatch() {
  if (matchingIndices.value.length === 0) {
    return
  }

  activeMatchPosition.value = (activeMatchPosition.value + 1) % matchingIndices.value.length
  scrollToCurrentMatch()
}

function previousMatch() {
  if (matchingIndices.value.length === 0) {
    return
  }

  activeMatchPosition.value = (activeMatchPosition.value - 1 + matchingIndices.value.length) % matchingIndices.value.length
  scrollToCurrentMatch()
}

function onSearchKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') {
    return
  }

  event.preventDefault()
  if (event.shiftKey) {
    previousMatch()
  }
  else {
    nextMatch()
  }
}

function clearHighlights() {
  if (!supportsCustomHighlight) {
    return
  }

  CSS.highlights.delete(HIGHLIGHT_MATCH)
  CSS.highlights.delete(HIGHLIGHT_CURRENT)
}

function updateHighlights() {
  if (!supportsCustomHighlight) {
    return
  }

  clearHighlights()

  const query = normalizedSearch.value
  const container = cuesContainerRef.value
  if (!query || !container || !model.value) {
    return
  }

  const matchRanges: Range[] = []
  const currentRanges: Range[] = []
  const currentRow = currentMatchRowIndex.value

  const cueElements = container.querySelectorAll<HTMLElement>('.cue-text')
  for (const el of cueElements) {
    const cueIndex = Number(el.dataset.cueIndex)
    const isCurrent = currentRow !== undefined && cueIndex === currentRow

    const treeWalker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let currentNode = treeWalker.nextNode()
    while (currentNode) {
      const text = currentNode.textContent ?? ''
      const lowerText = text.toLowerCase()
      let pos = lowerText.indexOf(query)

      while (pos !== -1) {
        const range = new Range()
        range.setStart(currentNode, pos)
        range.setEnd(currentNode, pos + query.length)
        if (isCurrent) {
          currentRanges.push(range)
        }
        else {
          matchRanges.push(range)
        }
        pos = lowerText.indexOf(query, pos + query.length)
      }

      currentNode = treeWalker.nextNode()
    }
  }

  if (matchRanges.length > 0) {
    const matchHighlight = new Highlight(...matchRanges)
    matchHighlight.priority = 0
    CSS.highlights.set(HIGHLIGHT_MATCH, matchHighlight)
  }

  if (currentRanges.length > 0) {
    const currentHighlight = new Highlight(...currentRanges)
    currentHighlight.priority = 1
    CSS.highlights.set(HIGHLIGHT_CURRENT, currentHighlight)
  }
}

function getHighlightedParts(text: string): { text: string, match: boolean }[] {
  const query = normalizedSearch.value
  if (!query) {
    return [{ text, match: false }]
  }

  const parts: { text: string, match: boolean }[] = []
  const lowerText = text.toLowerCase()
  let lastIndex = 0
  let pos = lowerText.indexOf(query)

  while (pos !== -1) {
    if (pos > lastIndex) {
      parts.push({ text: text.slice(lastIndex, pos), match: false })
    }
    parts.push({ text: text.slice(pos, pos + query.length), match: true })
    lastIndex = pos + query.length
    pos = lowerText.indexOf(query, lastIndex)
  }

  if (lastIndex < text.length) {
    parts.push({ text: text.slice(lastIndex), match: false })
  }

  return parts
}

watch(normalizedSearch, (query) => {
  activeMatchPosition.value = 0
  if (query && matchingIndices.value.length > 0) {
    scrollToCurrentMatch()
  }
  nextTick(updateHighlights)
})

watch(matchingIndices, (indices) => {
  if (indices.length === 0 || activeMatchPosition.value >= indices.length) {
    activeMatchPosition.value = 0
  }
  nextTick(updateHighlights)
})

watch(currentMatchRowIndex, () => {
  nextTick(updateHighlights)
})

useMutationObserver(cuesContainerRef, () => {
  if (normalizedSearch.value) {
    updateHighlights()
  }
}, {
  childList: true,
  subtree: true,
  characterData: true,
})

onBeforeUnmount(() => {
  clearHighlights()
})

const currentIndex = ref<number>()
function onTimeUpdate(time: number) {
  if (!videoRef.value || !tableRef.value) {
    return
  }

  const index = modifiedCues.value.findIndex((cue) => {
    return cue.startTime <= time && cue.endTime > time
  })

  if (currentIndex.value !== index) {
    currentIndex.value = index

    if (index !== -1) {
      tableRef.value.scrollToIndex(index, 'center')
    }
  }
}

const rows = computed<{
  cue: Cue
  index: number
  active: boolean
  isMatch: boolean
  isCurrentMatch: boolean
}[]>(() => modifiedCues.value.map((cue, index) => {
  return {
    cue,
    index,
    active: index === currentIndex.value,
    isMatch: matchingIndexSet.value.has(index),
    isCurrentMatch: index === currentMatchRowIndex.value,
  }
}))

function getRowProps({
  item,
  index,
}: {
  item: {
    cue: Cue
    index: number
    active: boolean
    isMatch: boolean
    isCurrentMatch: boolean
  }
  index: number
}) {
  return {
    class: [
      item.active ? 'active-row' : undefined,
      item.isMatch ? 'search-match-row' : undefined,
      item.isCurrentMatch ? 'search-current-row' : undefined,
      deleteLines.value.includes(index) ? 'deleted' : undefined,
    ]
      .filter(Boolean)
      .join(' '),
  }
}
</script>

<template>
  <v-dialog
    v-model="model"
    width="1200"
    :fullscreen="xs"
    persistent
  >
    <v-card
      :loading="loading"
    >
      <v-form
        ref="form"
        v-model="valid"
        validate-on="lazy submit"
        @submit.prevent="submit"
      >
        <v-card-title class="d-flex align-center justify-space-between">
          <span>
            Edit subtitle
            <span
              v-if="title"
              class="text-medium-emphasis"
            >
              “{{ title }}”
            </span>
          </span>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            @click="model = false"
          />
        </v-card-title>
        <v-divider />
        <v-card-text>
          <v-row>
            <v-col>
              <div
                class="overflow-y-auto overflow-x-hidden height pt-2 pr-1"
              >
                <div class="d-flex flex-column ga-3">
                  <v-select
                    v-if="availableLanguages.length > 1"
                    v-model="language"
                    :items="availableLanguages"
                    label="Language"
                    autofocus
                  />
                  <input-asset
                    v-if="!asset"
                    v-model="assetId"
                    label="Asset"
                    :rules="[(v: string) => !!v || 'Please select an asset']"
                  />
                  <v-responsive
                    :aspect-ratio="16/9"
                    class="rounded-lg overflow-hidden bg-black flex-shrink-0 mb-3"
                  >
                    <vaem-player
                      v-if="stream && model"
                      ref="video"
                      :src="stream.stream"
                      :text-tracks="textTracks"
                      :aspect-ratio="16/9"
                      @timeupdate="onTimeUpdate"
                    />
                  </v-responsive>
                  <v-select
                    v-model="speedAdjustment"
                    label="Speed adjustment"
                    :items="speedAdjustmentItems"
                  />
                  <v-slide-y-transition>
                    <input-time
                      v-if="speedAdjustment !== 'manual'"
                      v-model="delay"
                      label="Delay"
                      allow-negative
                    />
                  </v-slide-y-transition>
                  <v-slide-y-transition>
                    <v-number-input
                      v-if="speedAdjustment === 'factor'"
                      v-model="factor"
                      type="number"
                      label="Factor"
                      :precision="null"
                    />
                    <v-row v-else-if="speedAdjustment === 'framerate'">
                      <v-col>
                        <v-select
                          v-model="sourceFramerate"
                          :items="frameRates"
                          label="Source"
                        />
                      </v-col>
                      <v-col>
                        <v-select
                          v-model="destinationFramerate"
                          :items="frameRates"
                          label="Destination"
                        />
                      </v-col>
                    </v-row>
                    <div v-else-if="speedAdjustment === 'manual'">
                      <v-row
                        v-for="(item, index) of manual"
                        :key="`manual${index}`"
                      >
                        <v-col>
                          <v-text-field
                            v-model="item.index"
                            type="number"
                            :label="`Index ${1 + index}`"
                            persistent-hint
                            :hint="cues[item.index] && cues[item.index]?.text"
                          />
                        </v-col>
                        <v-col>
                          <input-time
                            v-model="item.destination"
                            label="Time"
                          />
                        </v-col>
                      </v-row>
                    </div>
                  </v-slide-y-transition>
                </div>
              </div>
            </v-col>
            <v-col class="d-flex flex-column">
              <div
                class="flex-grow-1 overflow-hidden height rounded-lg border d-flex flex-column"
              >
                <div class="d-flex align-center ga-1 pa-2 border-b bg-surface-light">
                  <v-text-field
                    v-model="search"
                    prepend-inner-icon="mdi-magnify"
                    placeholder="Search subtitles…"
                    clearable
                    hide-details
                    class="flex-grow-1"
                    @keydown="onSearchKeydown"
                  />
                  <span
                    v-if="normalizedSearch"
                    class="text-caption text-medium-emphasis tabular-nums px-2 text-no-wrap"
                    aria-live="polite"
                  >
                    {{ matchingIndices.length > 0 ? `${activeMatchPosition + 1} / ${matchingIndices.length}` : '0 / 0' }}
                  </span>
                  <v-btn
                    type="button"
                    icon="mdi-chevron-up"
                    variant="text"
                    size="small"
                    density="comfortable"
                    :disabled="matchingIndices.length === 0"
                    title="Previous match (Shift+Enter)"
                    aria-label="Previous match"
                    @click="previousMatch"
                  />
                  <v-btn
                    type="button"
                    icon="mdi-chevron-down"
                    variant="text"
                    size="small"
                    density="comfortable"
                    :disabled="matchingIndices.length === 0"
                    title="Next match (Enter)"
                    aria-label="Next match"
                    @click="nextMatch"
                  />
                  <v-divider
                    vertical
                    inset
                    class="mx-1"
                  />
                  <v-btn
                    type="button"
                    icon="mdi-arrow-collapse-up"
                    variant="text"
                    size="small"
                    density="comfortable"
                    :disabled="rows.length === 0"
                    title="Scroll to top"
                    aria-label="Scroll to top"
                    @click="scrollToTop"
                  />
                  <v-btn
                    type="button"
                    icon="mdi-arrow-collapse-down"
                    variant="text"
                    size="small"
                    density="comfortable"
                    :disabled="rows.length === 0"
                    title="Scroll to bottom"
                    aria-label="Scroll to bottom"
                    @click="scrollToBottom"
                  />
                </div>
                <div
                  ref="cuesContainer"
                  class="flex-grow-1 overflow-hidden"
                  style="min-height: 0;"
                >
                  <v-data-table-virtual
                    ref="table"
                    :headers="cueHeaders"
                    :items="rows"
                    class="cues vaem-data-table h-100"
                    height="100%"
                    fixed-header
                    :row-props="getRowProps"
                    @click:row="navigate"
                  >
                    <template #[`item.cue.startTime`]="{ item }">
                      <span class="tabular-nums">{{ secondsToString(item.cue.startTime) }}</span>
                    </template>
                    <template #[`item.cue.endTime`]="{ item }">
                      <span class="tabular-nums">{{ secondsToString(item.cue.endTime) }}</span>
                    </template>
                    <template #[`item.cue.text`]="{ item }">
                      <span
                        v-if="supportsCustomHighlight"
                        class="cue-text"
                        :data-cue-index="item.index"
                      >{{ item.cue.text }}</span>
                      <span
                        v-else
                        class="cue-text"
                      >
                        <template
                          v-for="(part, partIndex) in getHighlightedParts(item.cue.text)"
                          :key="partIndex"
                        >
                          <mark
                            v-if="part.match"
                            :class="['cue-search-mark', { 'cue-search-mark--current': item.isCurrentMatch }]"
                          >{{ part.text }}</mark>
                          <template v-else>{{ part.text }}</template>
                        </template>
                      </span>
                    </template>
                    <template #[`item.actions`]="{ index }">
                      <div class="actions">
                        <v-btn
                          v-if="!deleteLines.includes(index)"
                          icon="mdi-delete-outline"
                          variant="text"
                          size="small"
                          color="error"
                          @click.stop.prevent="deleteLine(index)"
                        />
                        <v-btn
                          v-else
                          icon="mdi-undo"
                          variant="text"
                          size="small"
                          @click.stop.prevent="undeleteLine(index)"
                        />
                      </div>
                    </template>
                  </v-data-table-virtual>
                </div>
              </div>
            </v-col>
          </v-row>
        </v-card-text>
        <v-divider />
        <v-card-actions>
          <v-spacer />
          <v-btn
            type="button"
            variant="text"
            @click="model = false"
          >
            Cancel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            type="submit"
            :loading="saving"
            :disabled="saving"
          >
            Save
          </v-btn>
        </v-card-actions>
      </v-form>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.height {
  height: 76vh;
}

.cues {
  min-height: 0;
}

.cues :deep(thead th) {
  background: rgb(var(--v-theme-surface-light)) !important;
}

.actions {
  opacity: 0;
  transition: opacity 0.2s;
}

tr:hover .actions {
  opacity: 1;
}

:deep(tr.deleted td),
:deep(tr.deleted th) {
  text-decoration: line-through;
}

:deep(.active-row) {
  background-color: #e8f5e920 !important;
}

:deep(.search-match-row) {
  background-color: rgba(253, 224, 71, 0.08) !important;
}

:deep(.search-current-row) {
  background-color: rgba(251, 146, 60, 0.16) !important;
}

.cue-search-mark {
  background-color: #fde047;
  color: #0f172a;
  text-decoration: underline;
  border-radius: 2px;
}

.cue-search-mark--current {
  background-color: #fb923c;
  color: #0f172a;
  text-decoration: underline;
}
</style>

<style>
::highlight(subtitle-search-match) {
  background-color: #fde047;
  color: #0f172a;
  text-decoration: underline;
}

::highlight(subtitle-search-current) {
  background-color: #fb923c;
  color: #0f172a;
  text-decoration: underline;
}
</style>
