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
import bytes from 'bytes'
import type { UploadQueueItem, UploadStatus } from '~/composables/useUploadQueue.js'

const props = defineProps<{
  items: UploadQueueItem[]
  isUploading: boolean
  isPaused: boolean
  isPreparing: boolean
  hasResumable: boolean
  hasCompleted: boolean
  transferRate: number
  overallProgress: {
    loaded: number
    total: number
    percent: number
    completedCount: number
    totalCount: number
  }
  etaSeconds: number | null
}>()

const emit = defineEmits<{
  addFiles: [files: File[]]
  pause: []
  resume: []
  resumeItem: [uid: string]
  cancelItem: [uid: string]
  cancelAll: []
  removeItem: [uid: string]
  moveItem: [uid: string, direction: 'up' | 'down']
  clearCompleted: []
}>()

const model = defineModel<boolean>({
  required: true,
})

const fileInputRef = useTemplateRef<HTMLInputElement>('fileInput')
const isDraggingOver = ref(false)

function openFilePicker() {
  fileInputRef.value?.click()
}

function onFileChange(event: Event) {
  if (!(event.target instanceof HTMLInputElement) || !event.target.files?.length) {
    return
  }
  emit('addFiles', [...event.target.files])
  event.target.value = ''
}

function onDrop(event: DragEvent) {
  isDraggingOver.value = false
  if (!event.dataTransfer?.files?.length) {
    return
  }
  emit('addFiles', [...event.dataTransfer.files])
}

function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '—'
  }
  const totalSeconds = Math.ceil(seconds)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const secs = totalSeconds % 60

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`
  }
  if (minutes > 0) {
    return `${minutes}m ${String(secs).padStart(2, '0')}s`
  }
  return `${secs}s`
}

function formatRate(bytesPerSecond: number): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) {
    return '—'
  }
  return `${bytes(bytesPerSecond)}/s`
}

function itemPercent(item: UploadQueueItem): number {
  if (item.total <= 0) {
    return item.status === 'completed' ? 100 : 0
  }
  return Math.min(100, Math.round((item.loaded / item.total) * 100))
}

function statusMeta(status: UploadStatus): { label: string, color: string } {
  switch (status) {
    case 'uploading':
      return { label: 'Uploading', color: 'primary' }
    case 'queued':
      return { label: 'Queued', color: 'default' }
    case 'paused':
      return { label: 'Paused', color: 'warning' }
    case 'completed':
      return { label: 'Completed', color: 'success' }
    case 'cancelled':
      return { label: 'Cancelled', color: 'warning' }
    case 'error':
      return { label: 'Failed', color: 'error' }
  }
}

function fileIcon(file: File): string {
  if (file.type.startsWith('video/')) {
    return 'mdi-file-video-outline'
  }
  if (/\.(vtt|srt|ass|ssa)$/i.test(file.name)) {
    return 'mdi-subtitles-outline'
  }
  return 'mdi-file-outline'
}

function canMove(index: number, direction: 'up' | 'down'): boolean {
  const item = props.items[index]
  if (!item || item.status !== 'queued') {
    return false
  }
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  const target = props.items[targetIndex]
  return target?.status === 'queued'
}

const overallColor = computed(() => {
  if (props.overallProgress.totalCount > 0 && props.overallProgress.completedCount === props.overallProgress.totalCount) {
    return 'success'
  }
  if (props.isPaused || props.hasResumable) {
    return 'warning'
  }
  return 'primary'
})
</script>

<template>
  <v-dialog
    v-model="model"
    width="720"
    max-width="95vw"
  >
    <v-card :loading="isPreparing">
      <v-card-title class="d-flex align-center justify-space-between">
        <div class="d-flex align-center ga-2">
          <v-icon
            icon="mdi-cloud-upload-outline"
            color="primary"
          />
          <span>Upload Queue</span>
          <v-chip
            v-if="items.length > 0"
            size="x-small"
            variant="tonal"
            color="primary"
            class="tabular-nums"
          >
            {{ overallProgress.completedCount }} / {{ overallProgress.totalCount }}
          </v-chip>
        </div>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          aria-label="Close upload dialog"
          @click="model = false"
        />
      </v-card-title>
      <v-divider />

      <v-card-text class="d-flex flex-column ga-4">
        <div
          v-if="items.length > 0"
          class="overall-summary pa-3 rounded-lg"
        >
          <div class="d-flex align-center justify-space-between mb-2">
            <div class="text-body-2 font-weight-medium">
              Overall progress
            </div>
            <div class="text-body-2 font-weight-semibold tabular-nums">
              {{ overallProgress.percent }}%
            </div>
          </div>
          <v-progress-linear
            :model-value="overallProgress.percent"
            :color="overallColor"
            height="8"
            rounded="pill"
            class="mb-2"
          />
          <div class="d-flex flex-wrap align-center justify-space-between ga-2 text-caption text-medium-emphasis tabular-nums">
            <span>
              {{ bytes(overallProgress.loaded) }} / {{ bytes(overallProgress.total) }}
            </span>
            <div class="d-flex align-center ga-4">
              <span class="d-inline-flex align-center ga-1">
                <v-icon
                  icon="mdi-speedometer"
                  size="14"
                />
                {{ isUploading ? formatRate(transferRate) : '—' }}
              </span>
              <span class="d-inline-flex align-center ga-1">
                <v-icon
                  icon="mdi-clock-outline"
                  size="14"
                />
                <template v-if="isUploading">
                  ETA {{ formatEta(etaSeconds) }}
                </template>
                <template v-else-if="overallProgress.totalCount > 0 && overallProgress.completedCount === overallProgress.totalCount">
                  Completed
                </template>
                <template v-else-if="hasResumable">
                  Paused
                </template>
                <template v-else>
                  —
                </template>
              </span>
            </div>
          </div>
        </div>

        <input
          ref="fileInput"
          type="file"
          multiple
          class="d-none"
          @change="onFileChange"
        >

        <div
          class="upload-dropzone d-flex flex-column align-center justify-center ga-1 pa-4 rounded-lg text-center"
          :class="{ 'upload-dropzone--active': isDraggingOver }"
          role="button"
          tabindex="0"
          @click="openFilePicker"
          @keydown.enter.prevent="openFilePicker"
          @keydown.space.prevent="openFilePicker"
          @dragenter.prevent="isDraggingOver = true"
          @dragover.prevent="isDraggingOver = true"
          @dragleave.prevent="isDraggingOver = false"
          @drop.prevent="onDrop"
        >
          <v-icon
            icon="mdi-file-plus-outline"
            size="28"
            color="primary"
          />
          <div class="text-body-2 font-weight-medium">
            Drop files here or click to add to queue
          </div>
          <div class="text-caption text-medium-emphasis">
            You can add more files at any time while uploads are in progress
          </div>
        </div>

        <div
          v-if="items.length > 0"
          class="queue-list d-flex flex-column ga-2"
        >
          <div
            v-for="(item, index) in items"
            :key="item.uid"
            class="queue-item pa-3 rounded-lg"
          >
            <div class="d-flex align-center justify-space-between ga-2 mb-1">
              <div class="d-flex align-center ga-2 min-width-0 flex-grow-1">
                <v-icon
                  :icon="fileIcon(item.file)"
                  size="18"
                  class="text-medium-emphasis flex-shrink-0"
                />
                <span
                  class="text-body-2 font-weight-medium text-truncate"
                  :title="item.file.name"
                >
                  {{ item.file.name }}
                </span>
                <v-chip
                  size="x-small"
                  variant="tonal"
                  :color="statusMeta(item.status).color"
                  class="flex-shrink-0"
                >
                  {{ statusMeta(item.status).label }}
                </v-chip>
              </div>
              <div class="d-flex align-center flex-shrink-0">
                <v-btn
                  v-if="item.status === 'queued'"
                  icon="mdi-arrow-up"
                  variant="text"
                  size="x-small"
                  :disabled="!canMove(index, 'up')"
                  aria-label="Move up in queue"
                  @click="emit('moveItem', item.uid, 'up')"
                />
                <v-btn
                  v-if="item.status === 'queued'"
                  icon="mdi-arrow-down"
                  variant="text"
                  size="x-small"
                  :disabled="!canMove(index, 'down')"
                  aria-label="Move down in queue"
                  @click="emit('moveItem', item.uid, 'down')"
                />
                <v-btn
                  v-if="item.status === 'paused' || item.status === 'cancelled' || item.status === 'error'"
                  icon="mdi-play"
                  variant="text"
                  size="x-small"
                  color="primary"
                  aria-label="Resume upload"
                  @click="emit('resumeItem', item.uid)"
                />
                <v-btn
                  v-if="item.status === 'uploading' || item.status === 'queued'"
                  icon="mdi-stop-circle-outline"
                  variant="text"
                  size="x-small"
                  color="warning"
                  aria-label="Cancel upload"
                  @click="emit('cancelItem', item.uid)"
                />
                <v-btn
                  icon="mdi-close"
                  variant="text"
                  size="x-small"
                  aria-label="Remove from queue"
                  @click="emit('removeItem', item.uid)"
                />
              </div>
            </div>

            <div class="d-flex align-center ga-2">
              <v-progress-linear
                :model-value="itemPercent(item)"
                :color="statusMeta(item.status).color === 'default' ? 'primary' : statusMeta(item.status).color"
                height="6"
                rounded="pill"
                class="flex-grow-1"
              />
              <span class="text-caption tabular-nums text-medium-emphasis flex-shrink-0">
                {{ bytes(item.loaded) }} / {{ bytes(item.total) }} ({{ itemPercent(item) }}%)
              </span>
            </div>

            <div
              v-if="item.error"
              class="text-caption text-error mt-1"
            >
              {{ item.error }}
            </div>
          </div>
        </div>
      </v-card-text>

      <v-divider />
      <v-card-actions class="flex-wrap ga-2">
        <v-btn
          v-if="hasCompleted"
          variant="text"
          size="small"
          @click="emit('clearCompleted')"
        >
          Clear completed
        </v-btn>
        <v-spacer />
        <v-btn
          variant="tonal"
          prepend-icon="mdi-plus"
          @click="openFilePicker"
        >
          Add files
        </v-btn>
        <v-btn
          v-if="isUploading"
          color="warning"
          variant="tonal"
          prepend-icon="mdi-pause"
          @click="emit('pause')"
        >
          Stop
        </v-btn>
        <v-btn
          v-if="isUploading"
          color="error"
          variant="text"
          @click="emit('cancelAll')"
        >
          Cancel all
        </v-btn>
        <v-btn
          v-if="hasResumable"
          color="primary"
          variant="flat"
          prepend-icon="mdi-play"
          @click="emit('resume')"
        >
          Resume
        </v-btn>
        <v-btn
          variant="text"
          @click="model = false"
        >
          Close
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped lang="scss">
.overall-summary {
  background: rgba(var(--v-theme-on-surface), 0.04);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.upload-dropzone {
  border: 1.5px dashed rgba(var(--v-theme-primary), 0.45);
  background: rgba(var(--v-theme-primary), 0.04);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;

  &:hover,
  &--active {
    border-color: rgb(var(--v-theme-primary));
    background: rgba(var(--v-theme-primary), 0.1);
  }
}

.queue-list {
  max-height: 45vh;
  overflow-y: auto;
}

.queue-item {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.min-width-0 {
  min-width: 0;
}
</style>
