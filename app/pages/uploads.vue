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
import type { DataTableHeader } from 'vuetify/framework'
import dayjs from 'dayjs'
import bytes from 'bytes'
import { FetchError } from 'ofetch'

import type { File as FileItem } from '~/types/File.js'
import type { Job } from '~/types/Job.js'
import type { ComponentExposed } from 'vue-component-type-helpers'
import type { CItemList } from '#components'
import type { FFProbe } from '~/types/ffmpeg.js'

const api = useAPI()
const snackbarStore = useSnackbarStore()
const confirm = useConfirm()
const sign = useSign()
const config = useRuntimeConfig().public
const authStore = useAuthStore()

const selected = ref<FileItem[]>([])
const itemsRef = useTemplateRef<ComponentExposed<typeof CItemList<FileItem>>>('items')

const headers: DataTableHeader[] = [
  {
    title: 'Name',
    value: 'name',
    sortable: true,
  },
  {
    title: 'Updated at',
    value: 'updatedAt',
    nowrap: true,
    sortable: true,
  },
  {
    title: 'Size',
    value: 'size',
    sortable: true,
  },
  {
    title: 'Type',
    value: 'type',
    sortable: true,
  },
  {
    title: 'Progress',
    value: 'progress',
  },
]

const resume = ref(false)

const onlyVideo = computed(() => selected.value.every(file => file.type === 'video'))
const allReady = computed(() => selected.value.every(isReady))

function isReady(file: FileItem) {
  return !file.sourceSize || file.sourceSize === file.size
}

function onInput(event: Event) {
  if (!(event.target instanceof HTMLInputElement) || !event.target.files) {
    return
  }

  return upload([...event.target.files])
}

async function encode(items: FileItem[]) {
  let done = 0
  const failed = []
  for (const { _id, name } of items) {
    try {
      const job = await api<Job>(`files/${_id}/encode`, {
        method: 'POST',
      })
      done += job.state === 'done' ? 1 : 0
    }
    catch (_e) {
      failed.push(name)
    }
  }

  if (failed.length > 0) {
    snackbarStore.setError(`The following files failed: ${failed.join(', ')}`)
  }
  else {
    const name = items.length === 1 ? 'Asset' : 'Assets'
    if (done !== items.length) {
      snackbarStore.setSuccess(`${name} created successfully`)
    }
    else {
      snackbarStore.setInfo(`${name} already encoded`)
    }
  }
}

const selectedItem = ref<FileItem>()
const assignToAssetDialog = ref(false)
function assignToAsset(item?: FileItem) {
  if (!item) {
    return
  }

  selectedItem.value = item
  assignToAssetDialog.value = true
}

async function remove(items: FileItem[]) {
  if (!(await confirm('Remove', `Are you sure you want to remove ${items.length > 1
    ? 'these files'
    : `"${items[0]?.title}"`
  }?`))) {
    return
  }

  for (const { _id } of items) {
    await api(`files/${_id}`, {
      method: 'DELETE',
    })
  }

  await itemsRef.value?.refresh?.()
}

const advancedEncodeDialog = ref(false)
function advancedEncode(item?: FileItem) {
  if (!item) {
    return
  }

  selectedItem.value = item
  advancedEncodeDialog.value = true
}

const editAndAssignToAssetDialog = ref(false)
const editAndAssignToAssetUrl = ref('')
function editAndAssignToAsset(item?: FileItem) {
  if (!item) {
    return
  }

  selectedItem.value = item
  editAndAssignToAssetUrl.value = /\.vtt$/i.exec(item.name)
    ? `/files/${item._id}/download`
    : `/files/${item._id}/convert.vtt`
  editAndAssignToAssetDialog.value = true
}

const ffprobe = ref<FFProbe | Record<string, unknown>>()
const ffprobeDialog = ref(false)
async function showInfo(item?: FileItem) {
  if (!item) {
    return
  }

  ffprobe.value = undefined
  try {
    ffprobe.value = await api<FFProbe>(`files/${item._id}/ffprobe`)
  }
  catch (e) {
    if (e instanceof FetchError) {
      ffprobe.value = e.response?._data
    }
    ffprobe.value = {
      error: 'An unknown error occurred',
    }
  }
  ffprobeDialog.value = true
}

async function download(item?: FileItem) {
  if (!item) {
    return
  }

  location.href = await sign(`files/${item._id}/download`)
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
    editAndAssignToAssetDialog.value = false
  }
  catch (e) {
    console.error(e)
    const message = e instanceof FetchError
      ? e.response?._data?.message
      : undefined
    snackbarStore.setError(message ?? 'An error occurred')
  }
  savingSubtitle.value = false
}

const queue: {
  file: File
  _id: string
}[] = []

const uploading = ref(false)
async function upload(sourceFiles: File[]) {
  // check for existing files
  const files: Record<string, { _id: string, start: number }>
    = Object.fromEntries(
      (await api<FileItem[]>('files', {
        query: {
          filter: JSON.stringify({
            name: {
              $in: [...sourceFiles].map(({ name }) => name),
            },
          }),
        },
      })).map((file: FileItem) => [file.name, {
        _id: file._id,
        start: file.size,
      }]),
    )

  // prepare queue
  for (const file of sourceFiles) {
    const { _id } = files[file.name] || {}
    queue.push({
      file,
      _id: _id ?? (await api<FileItem>('/files', {
        method: 'POST',
        body: {
          name: file.name,
          sourceSize: file.size,
        },
      }))._id,
    })
  }
  await itemsRef.value?.refresh?.()
  if (!uploading.value) {
    uploadNext().catch((e) => {
      console.warn(`Error uploading file: ${e.toString()}`)
    })
  }
}

class AbortError extends Error {}

const uploadProgress = ref<Record<string, {
  loaded: number
  total: number
}>>({})

async function uploadNext() {
  if (queue.length === 0) {
    return
  }

  uploading.value = true
  resume.value = false
  const { file, _id } = queue.shift()!

  let tries = 10
  let done = false
  let prevStart = 0
  while (!done && tries > 0) {
    const request = new XMLHttpRequest()

    try {
      const { size: start } = await api<FileItem>(`files/${_id}/upload`)
      if (start - prevStart > 1000) {
        // reset tries if there is still progression
        tries = 10
      }
      prevStart = start

      uploadProgress.value[_id] = {
        loaded: start,
        total: file.size,
      }

      await new Promise<void>((resolve, reject) => {
        request.upload.addEventListener('loadend', () => {
          uploadProgress.value[_id]!.loaded = uploadProgress.value[_id]?.total ?? 0
          resolve()
        })
        request.upload.addEventListener('progress', (event: ProgressEvent) => {
          uploadProgress.value[_id]!.loaded = start + event.loaded
        })
        request.addEventListener('error', reject)
        request.addEventListener('abort', () => reject(new AbortError()))

        request.open('PUT', new URL(`files/${_id}/upload/${start}`, config.apiUrl))
        request.setRequestHeader('content-type', file.type)
        request.setRequestHeader('authorization', `Bearer ${authStore.token}`)
        request.send(file.slice(start))
      })

      done = true
    }
    catch (e) {
      if (!(e instanceof AbortError)) {
        // retry
        tries--
        await new Promise(resolve => setTimeout(resolve, 1000))
        console.warn(e)
        console.log(`Retrying upload (${tries} tries left)`)
      }
      else {
        done = true
      }
    }
  }

  if (!done) {
    snackbarStore.setError('An error occurred during upload')
    queue.unshift({
      _id,
      file,
    })
    resume.value = true
  }

  await refreshNuxtData()

  if (done && queue.length > 0) {
    await uploadNext()
  }
  else {
    uploading.value = false
  }
}

function progress(item: FileItem): {
  modelValue: number
  color: string
} {
  const currentProgress = uploadProgress.value[item._id]
  const completeness = currentProgress
    ? currentProgress.loaded / currentProgress.total
    : item.size / (item.sourceSize === 0 ? item.size : item.sourceSize)

  return {
    modelValue: Math.min(100, Math.round(completeness * 100)),
    color: completeness >= 1 ? 'success' : 'primary',
  }
}

function fileTypeIcon(type?: string): string {
  if (type === 'video') {
    return 'mdi-file-video-outline'
  }
  if (type === 'subtitle') {
    return 'mdi-subtitles-outline'
  }
  return 'mdi-file-outline'
}

const dragCounter = ref(0)
const isDragging = computed(() => dragCounter.value > 0)

function onDragEnter(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) {
    return
  }
  dragCounter.value++
}

function onDragLeave() {
  dragCounter.value = Math.max(0, dragCounter.value - 1)
}

function onDragOver(event: DragEvent) {
  if (!event.dataTransfer || event.dataTransfer.files.length === 0) {
    return
  }

  event.dataTransfer.dropEffect = 'copy'
}

function onDrop(event: DragEvent) {
  dragCounter.value = 0
  if (!event.dataTransfer) {
    return
  }
  upload([...event.dataTransfer.files])
}

const previewDialog = ref(false)
function preview(item: FileItem) {
  selectedItem.value = item
  previewDialog.value = true
}
</script>

<template>
  <v-main
    class="fill-height position-relative"
    @dragenter.prevent="onDragEnter"
    @dragleave.prevent="onDragLeave"
    @dragover.prevent="onDragOver"
    @drop.prevent="onDrop"
  >
    <v-fade-transition>
      <div
        v-if="isDragging"
        class="dropzone-overlay d-flex flex-column align-center justify-center ga-3"
      >
        <div class="dropzone-icon d-flex align-center justify-center">
          <v-icon
            icon="mdi-cloud-upload-outline"
            size="36"
            color="primary"
          />
        </div>
        <div class="text-h6 font-weight-semibold">
          Drop files to upload
        </div>
        <div class="text-body-2 text-medium-emphasis">
          Video and subtitle files will be queued automatically
        </div>
      </div>
    </v-fade-transition>

    <div class="pa-4 pa-md-6">
      <c-item-list
        ref="items"
        v-model="selected"
        url="files"
        title="Uploads"
        subtitle="Drop or select video and subtitle files to encode or assign to assets."
        :headers="headers"
        default-sort="-updatedAt"
      >
        <template #headerActions>
          <v-btn
            v-if="!resume"
            tag="div"
            color="primary"
            variant="flat"
            prepend-icon="mdi-cloud-upload-outline"
            class="upload"
          >
            Upload
            <input
              type="file"
              multiple
              @change="onInput"
            >
          </v-btn>
          <v-btn
            v-else
            color="warning"
            variant="flat"
            prepend-icon="mdi-play-outline"
            @click="uploadNext"
          >
            Resume upload
          </v-btn>
        </template>
        <template #toolbar>
          <v-btn
            size="small"
            variant="tonal"
            color="primary"
            prepend-icon="mdi-movie-cog-outline"
            :disabled="selected.length === 0 || !onlyVideo || !allReady"
            @click="encode(selected)"
          >
            Encode
          </v-btn>
          <v-btn
            size="small"
            variant="tonal"
            prepend-icon="mdi-subtitles-outline"
            :disabled="selected.length !== 1 || selected[0]?.type !== 'subtitle'"
            @click="assignToAsset(selected[0])"
          >
            Assign to asset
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
            min-width="210"
            border
            rounded="lg"
          >
            <v-list-item
              v-if="item.type==='video' && isReady(item)"
              title="Advanced encode"
              prepend-icon="mdi-tune-variant"
              @click="advancedEncode(item)"
            />
            <v-list-item
              v-if="item.type==='subtitle'"
              title="Assign to asset"
              prepend-icon="mdi-link-plus"
              @click="assignToAsset(item)"
            />
            <v-list-item
              v-if="item.type==='subtitle'"
              title="Edit and assign to asset"
              prepend-icon="mdi-subtitles-outline"
              @click="editAndAssignToAsset(item)"
            />
            <v-list-item
              title="Show info"
              prepend-icon="mdi-code-json"
              @click="showInfo(item)"
            />
            <v-list-item
              v-if="isReady(item)"
              title="Download"
              prepend-icon="mdi-download-outline"
              @click="download(item)"
            />
            <v-list-item
              v-if="isReady(item)"
              title="Preview"
              prepend-icon="mdi-play-circle-outline"
              @click="preview(item)"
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
        <template #[`item.name`]="{ value, item }">
          <div class="d-flex align-center ga-2">
            <v-icon
              :icon="fileTypeIcon(item.type)"
              size="18"
              class="text-medium-emphasis flex-shrink-0"
            />
            <span class="font-weight-medium">{{ value }}</span>
          </div>
        </template>
        <template #[`item.type`]="{ value }">
          <v-chip
            size="x-small"
            variant="tonal"
            :color="value === 'video' ? 'primary' : value === 'subtitle' ? 'secondary' : undefined"
            class="text-capitalize"
          >
            {{ value }}
          </v-chip>
        </template>
        <template #[`item.size`]="{ value, item }">
          <span class="tabular-nums text-medium-emphasis">
            {{ bytes(uploadProgress[item._id]?.loaded ?? value) }}
          </span>
        </template>
        <template #[`item.updatedAt`]="{ value }">
          <span class="tabular-nums text-medium-emphasis">
            {{ dayjs(value).format('YYYY-MM-DD HH:mm') }}
          </span>
        </template>
        <template #[`item.progress`]="{ item }">
          <div
            class="d-flex align-center ga-2"
            style="min-width: 120px;"
          >
            <v-progress-linear
              v-bind="progress(item)"
              height="6"
              rounded="pill"
              class="flex-grow-1"
            />
            <span class="text-caption tabular-nums text-medium-emphasis">
              {{ progress(item).modelValue }}%
            </span>
          </div>
        </template>
      </c-item-list>
    </div>
    <dialog-assign-to-asset
      v-if="selectedItem"
      v-model="assignToAssetDialog"
      :file="selectedItem"
    />
    <dialog-advanced-encode
      v-if="selectedItem"
      v-model="advancedEncodeDialog"
      :file="selectedItem"
    />
    <dialog-subtitle-edit
      v-model="editAndAssignToAssetDialog"
      :url="editAndAssignToAssetUrl"
      :saving="savingSubtitle"
      @save="saveSubtitle"
    />
    <v-dialog
      v-model="ffprobeDialog"
      width="1024"
    >
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between">
          <span>FFprobe Info — {{ selectedItem?.name }}</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            @click="ffprobeDialog = false"
          />
        </v-card-title>
        <v-divider />
        <v-card-text
          class="overflow-y-auto"
          style="max-height: 70vh;"
        >
          <v-skeleton-loader
            v-if="ffprobe === undefined"
            type="article"
          />
          <c-tree-view
            v-else
            :value="{ ...ffprobe }"
            :options="{ rootObjectKey: selectedItem?.name }"
            class="py-2"
          />
        </v-card-text>
      </v-card>
    </v-dialog>
    <dialog-preview
      v-model="previewDialog"
      :file="selectedItem"
    />
  </v-main>
</template>

<style scoped lang="scss">
.upload {
  position: relative;
  overflow: hidden;

  :deep(.v-btn__content) {
    position: static;
  }

  input {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    top: 0;
    margin-left: -140px;
    width: calc(100% + 140px);
    opacity: 0;
    cursor: pointer;
  }
}

.dropzone-overlay {
  position: fixed;
  inset: 16px;
  z-index: 2000;
  border-radius: 20px;
  border: 2px dashed rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-surface), 0.9);
  backdrop-filter: blur(8px);
  pointer-events: none;
}

.dropzone-icon {
  width: 72px;
  height: 72px;
  border-radius: 20px;
  background: rgba(var(--v-theme-primary), 0.14);
}
</style>
