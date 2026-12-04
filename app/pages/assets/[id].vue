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
import type { SubmitEventPromise } from 'vuetify/framework'
import { languages } from '~/assets/languages.js'
import { downloadBlob } from '~/assets/downloadBlob.js'

const emit = defineEmits<{
  close: []
  saved: []
}>()

const route = useRoute()
const api = useAPI()
const sign = useSign()

interface Item extends Omit<Asset, 'subtitles'> {
  subtitles: Record<string, string | File>
}

const { data: item } = await useAsyncData<Item | null>(() => `asset-${route.params.id}`, async () => {
  return api<Item>(`assets/${route.params.id}`)
}, {
  default: () => null,
  lazy: true,
  deep: true,
})

const originalItem = ref<string>()

const uploading = ref(false)
const error = ref(false)
const errorMessage = ref('')
const showAddSubtitle = ref(false)
const labels = await api<string[]>('assets/distinct/labels')
const subtitle = ref<{
  language?: string
  file?: File
}>({})
const playerDialog = ref(false)
const thumbnail = ref<string>()
const labelsInput = ref('')

const showPlayer = computed(() => item.value?.state === 'verified')
const changed = computed(() => JSON.stringify(item.value) !== originalItem.value)
const availableLanguages = computed(() => {
  return languages.filter(value => !item.value?.subtitles?.[value])
})

watch(item, () => {
  resetDirty()
  updateThumbnail()
}, {
  immediate: true,
})

function resetDirty() {
  originalItem.value = JSON.stringify(item.value)
}

async function submit(validate: SubmitEventPromise) {
  if (!(await validate).valid || !item.value) {
    return
  }

  uploading.value = true
  error.value = false

  // remove deleted subtitles
  const originalSubtitles = JSON.parse(originalItem.value ?? '{}').subtitles ?? {}
  for (const language of Object.keys(originalSubtitles)) {
    if (originalSubtitles[language] && !item.value.subtitles?.[language]) {
      await api(`assets/${item.value._id}/subtitles/${language}`, {
        method: 'DELETE',
      })
    }
  }

  error.value = false
  // upload subtitles
  for (const [language, file] of Object.entries(item.value.subtitles ?? {})) {
    if (file instanceof File) {
      try {
        await api(`assets/${item.value._id}/subtitles/${language}/${file.name}`, {
          method: 'PUT',
          body: file,
          headers: {
            'content-type': file.type,
          },
        })
      }
      catch (e) {
        console.error(e)
        errorMessage.value = `Unable to convert subtitle for language '${language}'`
      }
    }
  }

  if (error.value) {
    uploading.value = false
    return
  }

  const {
    title,
    labels,
    public: _public,
  } = item.value
  await api(`assets/${item.value._id}`, {
    method: 'PUT',
    body: {
      title,
      labels,
      public: _public,
    },
  })

  emit('saved')
  uploading.value = false
  resetDirty()
}

async function addSubtitle(validate: SubmitEventPromise) {
  if (!item.value
    || !(await validate).valid
    || !subtitle.value.language
    || !subtitle.value.file
  ) {
    return
  }

  item.value.subtitles = {
    ...item.value.subtitles,
    [subtitle.value.language]: subtitle.value.file,
  }
  subtitle.value = {}
  showAddSubtitle.value = false
}

function removeSubtitle(language: string) {
  if (!item.value) {
    return
  }

  item.value.subtitles = Object.fromEntries(
    Object.entries(item.value.subtitles ?? {})
      .filter(([_language]) => _language !== language),
  )
}

async function downloadSubtitle(language: string) {
  if (!item.value) {
    return
  }

  const data = await api<Blob>(`assets/${item.value._id}/subtitles/${language}`, {
    responseType: 'blob',
    query: {
      direct: '1',
    },
  })
  downloadBlob(data, `${item.value.title}.${language}.vtt`)
}

function cancel() {
  item.value = originalItem.value
    ? JSON.parse(originalItem.value)
    : undefined
}

async function updateThumbnail() {
  if (!item.value) {
    thumbnail.value = undefined
    return
  }
  thumbnail.value = await sign(`assets/${item.value._id}/thumbnail/0.png`)
}
</script>

<template>
  <div
    v-if="item"
    class="d-flex flex-column fill-height"
  >
    <div class="d-flex align-center justify-space-between ga-2 px-5 py-4 border-b flex-shrink-0">
      <div class="overflow-hidden">
        <div class="text-subtitle-1 font-weight-semibold text-truncate">
          {{ item.title || 'Untitled asset' }}
        </div>
        <div class="d-flex align-center ga-2 mt-1">
          <v-chip
            size="x-small"
            variant="tonal"
            :color="item.state === 'verified' ? 'success' : 'info'"
            class="text-capitalize"
          >
            {{ item.state }}
          </v-chip>
          <span class="text-caption text-medium-emphasis tabular-nums text-truncate">
            {{ item._id }}
          </span>
        </div>
      </div>
      <v-btn
        icon="mdi-close"
        variant="text"
        size="small"
        title="Close inspector"
        @click="emit('close')"
      />
    </div>

    <v-form
      validate-on="lazy submit"
      class="d-flex flex-column flex-grow-1 overflow-hidden"
      @submit.prevent="submit"
    >
      <div class="flex-grow-1 overflow-y-auto px-5 py-4 d-flex flex-column ga-5">
        <div
          class="preview-frame rounded-lg overflow-hidden position-relative bg-surface-light border"
          :class="{ 'cursor-pointer': showPlayer }"
          @click="showPlayer && (playerDialog = true)"
        >
          <v-responsive :aspect-ratio="16/9">
            <v-img
              v-if="showPlayer"
              :src="thumbnail"
              :aspect-ratio="16/9"
              cover
            />
            <div
              v-else
              class="d-flex flex-column align-center justify-center fill-height text-medium-emphasis ga-2"
            >
              <v-icon
                icon="mdi-video-off-outline"
                size="32"
              />
              <span class="text-caption">Preview available once verified</span>
            </div>
            <div
              v-if="showPlayer"
              class="preview-scrim d-flex align-center justify-center"
            >
              <v-btn
                icon="mdi-play"
                size="large"
                class="play-button"
                variant="flat"
              />
            </div>
          </v-responsive>
        </div>

        <div class="d-flex flex-column ga-3">
          <div class="d-flex align-center justify-space-between px-3 py-2 rounded-lg bg-surface-light border">
            <div>
              <div class="text-body-2 font-weight-medium">
                Public visibility
              </div>
              <div class="text-caption text-medium-emphasis">
                Allow embedding and public playback
              </div>
            </div>
            <v-switch
              v-model="item.public"
              hide-details
            />
          </div>

          <v-text-field
            v-model="item.title"
            label="Title"
            hide-details="auto"
          />

          <v-combobox
            v-model="item.labels"
            v-model:search="labelsInput"
            label="Labels"
            chips
            closable-chips
            :items="labels"
            multiple
            autocomplete="off"
            hide-details="auto"
            @change="labelsInput=''"
          />
        </div>

        <v-divider />

        <div>
          <div class="d-flex align-center justify-space-between mb-3">
            <div class="text-subtitle-2 font-weight-semibold">
              Subtitles
            </div>
            <v-btn
              size="x-small"
              variant="tonal"
              color="primary"
              prepend-icon="mdi-plus"
              :disabled="availableLanguages.length === 0 || !['processed', 'verified'].includes(item.state)"
              @click="showAddSubtitle = true"
            >
              Add
            </v-btn>
          </div>

          <div
            v-if="Object.keys(item.subtitles || {}).length > 0"
            class="d-flex flex-wrap ga-2"
          >
            <v-chip
              v-for="language of Object.keys(item.subtitles || {})"
              :key="language"
              variant="tonal"
              color="primary"
              closable
              :prepend-icon="item.subtitles[language] ? 'mdi-download-outline' : 'mdi-subtitles-outline'"
              class="text-uppercase font-weight-medium"
              @click="item.subtitles[language] && downloadSubtitle(language)"
              @click:close="removeSubtitle(language)"
            >
              {{ language }}
            </v-chip>
          </div>
          <div
            v-else
            class="text-caption text-medium-emphasis"
          >
            No subtitles attached yet.
          </div>
        </div>

        <v-alert
          v-model="error"
          closable
          type="error"
          variant="tonal"
        >
          {{ errorMessage }}
        </v-alert>
      </div>

      <div class="d-flex align-center justify-end ga-2 px-5 py-3 border-t flex-shrink-0">
        <v-btn
          variant="text"
          :disabled="uploading || !changed"
          @click="cancel"
        >
          Cancel
        </v-btn>
        <v-btn
          type="submit"
          color="primary"
          variant="flat"
          :loading="uploading"
          :disabled="!changed"
        >
          Save changes
        </v-btn>
      </div>
    </v-form>

    <v-dialog
      v-model="showAddSubtitle"
      width="480"
    >
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between">
          <span>Add subtitle</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            @click="showAddSubtitle = false"
          />
        </v-card-title>
        <v-divider />
        <v-form @submit.prevent="addSubtitle">
          <v-card-text class="d-flex flex-column ga-3">
            <v-select
              v-model="subtitle.language"
              label="Language"
              :items="availableLanguages"
              autofocus
            />
            <v-file-input
              v-model="subtitle.file"
              label="Subtitle file"
              accept=".890,.stl,.pac,.srt,.vtt"
              prepend-icon=""
              prepend-inner-icon="mdi-paperclip"
            />
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn
              variant="text"
              @click="showAddSubtitle = false"
            >
              Cancel
            </v-btn>
            <v-btn
              type="submit"
              color="primary"
              variant="flat"
            >
              Add
            </v-btn>
          </v-card-actions>
        </v-form>
      </v-card>
    </v-dialog>

    <dialog-player
      v-model="playerDialog"
      :asset-id="item?._id"
    />
  </div>
</template>

<style scoped>
.preview-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.08) 0%, rgba(0, 0, 0, 0.42) 100%);
  transition: background 180ms ease;
}

.preview-frame:hover .preview-scrim {
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.14) 0%, rgba(0, 0, 0, 0.52) 100%);
}

.play-button {
  background: rgba(15, 23, 42, 0.65) !important;
  color: white !important;
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  transition: transform 160ms ease, background 160ms ease;
}

.preview-frame:hover .play-button {
  transform: scale(1.08);
  background: rgba(99, 102, 241, 0.9) !important;
}
</style>
