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
import { FetchError } from 'ofetch'

import type {
  DownloadJob,
  DownloadLinkType,
  EnqueueDownloadInput,
} from '~/types/Download.js'

const model = defineModel<boolean>({
  required: true,
})

const emit = defineEmits<{
  added: [job: DownloadJob]
}>()

const api = useAPI()
const snackbarStore = useSnackbarStore()

const LINK_TYPE_LABELS: Record<DownloadLinkType, string> = {
  aspera: 'Aspera',
  myairbridge: 'MyAirbridge',
  wetransfer: 'WeTransfer',
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  url: 'Direct URL',
}

const linkTypeItems: { title: string, value: DownloadLinkType | '' }[] = [
  { title: 'Auto-detect', value: '' },
  { title: 'Aspera', value: 'aspera' },
  { title: 'MyAirbridge', value: 'myairbridge' },
  { title: 'WeTransfer', value: 'wetransfer' },
  { title: 'YouTube', value: 'youtube' },
  { title: 'Vimeo', value: 'vimeo' },
  { title: 'Direct URL', value: 'url' },
]

const urlInput = ref('')
const selectedType = ref<DownloadLinkType | ''>('')
const passwordInput = ref('')
const showPassword = ref(false)
const urlError = ref<string | null>(null)
const submitting = ref(false)

function getErrorMessage(error: unknown, fallback = 'An error occurred'): string {
  if (error instanceof FetchError) {
    return error.response?._data?.error
      ?? error.response?._data?.message
      ?? error.message
      ?? fallback
  }
  return error instanceof Error ? error.message : fallback
}

function getJobDisplayTitle(job: DownloadJob): string {
  if (job.progress?.file) {
    return job.progress.file
  }
  const firstPath = job.specs?.[0]?.paths?.[0]?.source
  if (firstPath) {
    const segments = firstPath.split('/').filter(Boolean)
    return segments[segments.length - 1] || firstPath
  }
  if (job.url) {
    return job.url
  }
  return `Job ${job.id.slice(0, 8)}`
}

function guessLinkTypeFromUrl(rawUrl: string): DownloadLinkType | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
    if (host === 'wetransfer.com' || host.endsWith('.wetransfer.com') || host === 'we.tl' || host.endsWith('.we.tl')) {
      return 'wetransfer'
    }
    if (host === 'myairbridge.com' || host.endsWith('.myairbridge.com') || host === 'mab.to' || host.endsWith('.mab.to')) {
      return 'myairbridge'
    }
    if (
      host === 'youtube.com' || host.endsWith('.youtube.com')
      || host === 'youtu.be' || host.endsWith('.youtu.be')
      || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')
    ) {
      return 'youtube'
    }
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
      return 'vimeo'
    }
    return 'aspera'
  }
  catch {
    return null
  }
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  }
  catch {
    return false
  }
}

const detectedLinkType = computed<DownloadLinkType | null>(() => {
  const trimmed = (urlInput.value ?? '').trim()
  return trimmed ? guessLinkTypeFromUrl(trimmed) : null
})

const isVimeoUrl = computed(() => detectedLinkType.value === 'vimeo')

const typeHint = computed(() => {
  if (selectedType.value) {
    return `Override: ${LINK_TYPE_LABELS[selectedType.value]}`
  }
  return detectedLinkType.value ? `Detected: ${LINK_TYPE_LABELS[detectedLinkType.value]}` : 'Auto-detected from URL'
})

function validateUrlField(allowEmpty = false): boolean {
  const trimmed = (urlInput.value ?? '').trim()
  if (!trimmed) {
    urlError.value = allowEmpty ? null : 'Enter a download URL.'
    return allowEmpty
  }
  if (!isValidHttpUrl(trimmed)) {
    urlError.value = 'Enter a valid URL starting with http:// or https://.'
    return false
  }
  urlError.value = null
  return true
}

function onUrlInput() {
  if (urlError.value && isValidHttpUrl((urlInput.value ?? '').trim())) {
    urlError.value = null
  }
}

function onUrlBlur() {
  if ((urlInput.value ?? '').trim()) {
    validateUrlField(true)
  }
}

watch(model, (value) => {
  if (!value) {
    return
  }
  urlInput.value = ''
  selectedType.value = ''
  passwordInput.value = ''
  showPassword.value = false
  urlError.value = null
})

async function addDownload() {
  if (!validateUrlField(false)) {
    return
  }

  const url = (urlInput.value ?? '').trim()
  const payload: EnqueueDownloadInput = { url }
  if (selectedType.value) {
    payload.type = selectedType.value
  }
  if (isVimeoUrl.value && passwordInput.value) {
    payload.password = passwordInput.value
  }

  submitting.value = true
  try {
    const job = await api<DownloadJob>('downloads/downloads', {
      method: 'POST',
      body: payload,
    })
    model.value = false
    snackbarStore.setSuccess(`Added ${getJobDisplayTitle(job)} to the download queue`)
    emit('added', job)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to add download'))
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <v-dialog
    v-model="model"
    width="600"
    :persistent="submitting"
  >
    <v-card :loading="submitting">
      <v-card-title class="d-flex align-center justify-space-between">
        <span class="text-truncate">Add to queue</span>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          :disabled="submitting"
          @click="model = false"
        />
      </v-card-title>
      <v-divider />
      <v-form
        aria-label="Add download"
        @submit.prevent="addDownload"
      >
        <v-card-text class="d-flex flex-column ga-3">
          <v-text-field
            v-model="urlInput"
            label="Download URL"
            name="url"
            type="url"
            autofocus
            autocomplete="url"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            enterkeyhint="go"
            prepend-inner-icon="mdi-link-variant"
            placeholder="https://youtube.com/..., https://vimeo.com/..., https://we.tl/..., or Aspera URL"
            clearable
            :error-messages="urlError ? [urlError] : []"
            :hide-details="!urlError"
            @update:model-value="onUrlInput"
            @blur="onUrlBlur"
          />
          <v-select
            v-model="selectedType"
            label="Link type"
            name="type"
            :items="linkTypeItems"
            :hint="typeHint"
            persistent-hint
          />
          <v-text-field
            v-if="isVimeoUrl"
            v-model="passwordInput"
            label="Password"
            name="password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="off"
            prepend-inner-icon="mdi-lock-outline"
            :append-inner-icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
            placeholder="Optional password for password-protected Vimeo videos"
            hint="Leave blank if the video is not password-protected"
            persistent-hint
            clearable
            @click:append-inner="showPassword = !showPassword"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn
            variant="text"
            :disabled="submitting"
            @click="model = false"
          >
            Cancel
          </v-btn>
          <v-btn
            type="submit"
            color="primary"
            variant="flat"
            prepend-icon="mdi-plus"
            :loading="submitting"
            :disabled="submitting"
          >
            Add to queue
          </v-btn>
        </v-card-actions>
      </v-form>
    </v-card>
  </v-dialog>
</template>
