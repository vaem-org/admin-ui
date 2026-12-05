/*
 * VAEM - Asset manager
 * Copyright (C) 2026  Wouter van de Molengraft
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import type { File as FileItem } from '~/types/File.js'

export type UploadStatus = 'queued' | 'uploading' | 'paused' | 'completed' | 'cancelled' | 'error'

export interface UploadQueueItem {
  uid: string
  file: File
  _id?: string
  status: UploadStatus
  loaded: number
  total: number
  error?: string
}

class AbortError extends Error {}

interface ProgressSample {
  time: number
  bytes: number
}

const RATE_WINDOW_MS = 3000

export function useUploadQueue(options?: {
  onRefresh?: () => Promise<void> | void
}) {
  const api = useAPI()
  const snackbarStore = useSnackbarStore()
  const config = useRuntimeConfig().public
  const authStore = useAuthStore()

  const items = ref<UploadQueueItem[]>([])
  const uploadProgress = ref<Record<string, { loaded: number, total: number }>>({})
  const isPaused = ref(false)
  const isPreparing = ref(false)
  const transferRate = ref(0)

  let activeRequest: XMLHttpRequest | null = null
  let activeUid: string | null = null
  let abortReason: 'pause' | 'cancel' | 'remove' | null = null
  let running = false
  let samples: ProgressSample[] = []
  let uidCounter = 0

  const isUploading = computed(() =>
    items.value.some(item => item.status === 'uploading'),
  )

  const hasResumable = computed(() =>
    !isUploading.value && items.value.some(item =>
      item.status === 'paused'
      || item.status === 'cancelled'
      || item.status === 'error'
      || item.status === 'queued',
    ),
  )

  const hasCompleted = computed(() =>
    items.value.some(item => item.status === 'completed'),
  )

  const overallProgress = computed(() => {
    const relevant = items.value.filter(item => item.status !== 'cancelled')
    const total = relevant.reduce((sum, item) => sum + item.total, 0)
    const loaded = relevant.reduce((sum, item) => sum + Math.min(item.loaded, item.total), 0)
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0
    const completedCount = relevant.filter(item => item.status === 'completed').length

    return {
      loaded,
      total,
      percent,
      completedCount,
      totalCount: relevant.length,
    }
  })

  const remainingBytes = computed(() =>
    items.value
      .filter(item =>
        item.status === 'uploading'
        || item.status === 'queued'
        || item.status === 'paused',
      )
      .reduce((sum, item) => sum + Math.max(0, item.total - item.loaded), 0),
  )

  const etaSeconds = computed<number | null>(() => {
    if (!isUploading.value || transferRate.value <= 0 || remainingBytes.value <= 0) {
      return null
    }
    return remainingBytes.value / transferRate.value
  })

  function recordProgressSample(loadedBytes: number) {
    const now = performance.now()
    samples.push({ time: now, bytes: loadedBytes })

    const cutoff = now - RATE_WINDOW_MS
    while (samples.length > 2 && samples[0]!.time < cutoff) {
      samples.shift()
    }

    if (samples.length >= 2) {
      const first = samples[0]!
      const last = samples[samples.length - 1]!
      const elapsedSec = (last.time - first.time) / 1000
      if (elapsedSec >= 0.2) {
        const deltaBytes = Math.max(0, last.bytes - first.bytes)
        transferRate.value = deltaBytes / elapsedSec
      }
    }
  }

  function resetRateTracking() {
    samples = []
    transferRate.value = 0
  }

  async function addFiles(sourceFiles: File[]) {
    if (sourceFiles.length === 0) {
      return
    }

    isPreparing.value = true
    try {
      const existingList = await api<FileItem[]>('files', {
        query: {
          filter: JSON.stringify({
            name: {
              $in: sourceFiles.map(({ name }) => name),
            },
          }),
        },
      })

      const existingByName: Record<string, { _id: string, start: number }> = Object.fromEntries(
        existingList.map(file => [file.name, {
          _id: file._id,
          start: file.size,
        }]),
      )

      for (const file of sourceFiles) {
        const existing = existingByName[file.name]
        const _id = existing?._id ?? (await api<FileItem>('/files', {
          method: 'POST',
          body: {
            name: file.name,
            sourceSize: file.size,
          },
        }))._id

        const start = existing?.start ?? 0
        const alreadyInQueue = items.value.find(
          item => item._id === _id && (item.status === 'queued' || item.status === 'uploading'),
        )
        if (alreadyInQueue) {
          continue
        }

        items.value.push({
          uid: `upload-${++uidCounter}`,
          file,
          _id,
          status: 'queued',
          loaded: start,
          total: file.size,
        })

        uploadProgress.value[_id] = {
          loaded: start,
          total: file.size,
        }
      }

      await options?.onRefresh?.()

      if (!running && !isPaused.value) {
        void processQueue()
      }
    }
    catch (e) {
      console.error(e)
      snackbarStore.setError('Failed to prepare files for upload')
    }
    finally {
      isPreparing.value = false
    }
  }

  async function processQueue() {
    if (running) {
      return
    }
    running = true

    try {
      while (!isPaused.value) {
        const nextItem = items.value.find(item => item.status === 'queued')
        if (!nextItem) {
          break
        }

        await uploadItem(nextItem)
      }
    }
    finally {
      running = false
      resetRateTracking()
    }
  }

  async function uploadItem(item: UploadQueueItem) {
    if (!item._id) {
      item.status = 'error'
      item.error = 'Missing file identifier'
      return
    }

    const _id = item._id
    item.status = 'uploading'
    item.error = undefined
    activeUid = item.uid
    abortReason = null
    resetRateTracking()

    let tries = 10
    let done = false
    let prevStart = 0

    while (!done && tries > 0) {
      const request = new XMLHttpRequest()
      activeRequest = request

      try {
        const { size: start } = await api<FileItem>(`files/${_id}/upload`)
        if (abortReason) {
          throw new AbortError()
        }

        if (start - prevStart > 1000) {
          tries = 10
        }
        prevStart = start

        item.loaded = start
        uploadProgress.value[_id] = {
          loaded: start,
          total: item.file.size,
        }

        if (start >= item.file.size && item.file.size > 0) {
          item.loaded = item.file.size
          uploadProgress.value[_id] = {
            loaded: item.file.size,
            total: item.file.size,
          }
          done = true
          break
        }

        samples = [{ time: performance.now(), bytes: start }]

        await new Promise<void>((resolve, reject) => {
          request.upload.addEventListener('progress', (event: ProgressEvent) => {
            const loaded = start + event.loaded
            item.loaded = Math.min(loaded, item.total)
            uploadProgress.value[_id] = {
              loaded: item.loaded,
              total: item.total,
            }
            recordProgressSample(loaded)
          })
          request.addEventListener('load', () => {
            if (request.status >= 200 && request.status < 300) {
              item.loaded = item.total
              uploadProgress.value[_id] = {
                loaded: item.total,
                total: item.total,
              }
              resolve()
            }
            else {
              reject(new Error(`Upload failed with status ${request.status}`))
            }
          })
          request.addEventListener('error', () => reject(new Error('Network error during upload')))
          request.addEventListener('abort', () => reject(new AbortError()))

          request.open('PUT', new URL(`files/${_id}/upload/${start}`, config.apiUrl))
          request.setRequestHeader('content-type', item.file.type || 'application/octet-stream')
          request.setRequestHeader('authorization', `Bearer ${authStore.token}`)
          request.send(item.file.slice(start))
        })

        done = true
      }
      catch (e) {
        if (e instanceof AbortError) {
          break
        }
        tries--
        console.warn(e)
        if (tries > 0 && !abortReason) {
          await new Promise(resolve => setTimeout(resolve, 1000))
        }
      }
      finally {
        if (activeRequest === request) {
          activeRequest = null
        }
      }
    }

    activeUid = null
    const reason = abortReason
    abortReason = null

    if (done) {
      item.status = 'completed'
    }
    else if (reason === 'pause') {
      item.status = 'paused'
    }
    else if (reason === 'cancel') {
      item.status = 'cancelled'
    }
    else if (reason === 'remove') {
      // already removed from items
    }
    else {
      item.status = 'error'
      item.error = 'An error occurred during upload'
      isPaused.value = true
      snackbarStore.setError(`Upload failed for ${item.file.name}`)
    }

    await refreshNuxtData()
    await options?.onRefresh?.()
  }

  function pause() {
    isPaused.value = true
    resetRateTracking()
    if (activeRequest) {
      abortReason = 'pause'
      activeRequest.abort()
    }
  }

  function resume() {
    isPaused.value = false
    const hasPausedOrQueued = items.value.some(
      item => item.status === 'paused' || item.status === 'queued',
    )

    for (const item of items.value) {
      if (item.status === 'paused') {
        item.status = 'queued'
        item.error = undefined
      }
      else if (!hasPausedOrQueued && (item.status === 'cancelled' || item.status === 'error')) {
        item.status = 'queued'
        item.error = undefined
      }
    }

    void processQueue()
  }

  function resumeItem(uid: string) {
    const item = items.value.find(i => i.uid === uid)
    if (!item) {
      return
    }
    if (item.status === 'paused' || item.status === 'cancelled' || item.status === 'error') {
      item.status = 'queued'
      item.error = undefined
      isPaused.value = false
      void processQueue()
    }
  }

  function cancelItem(uid: string) {
    const item = items.value.find(i => i.uid === uid)
    if (!item) {
      return
    }
    if (activeUid === uid && activeRequest) {
      abortReason = 'cancel'
      activeRequest.abort()
    }
    else if (item.status === 'queued' || item.status === 'paused') {
      item.status = 'cancelled'
    }
  }

  function cancelAll() {
    isPaused.value = true
    resetRateTracking()
    for (const item of items.value) {
      if (item.status === 'queued' || item.status === 'paused') {
        item.status = 'cancelled'
      }
    }
    if (activeRequest) {
      abortReason = 'cancel'
      activeRequest.abort()
    }
  }

  function removeItem(uid: string) {
    const index = items.value.findIndex(i => i.uid === uid)
    if (index === -1) {
      return
    }
    if (activeUid === uid && activeRequest) {
      abortReason = 'remove'
      activeRequest.abort()
    }
    items.value.splice(index, 1)
  }

  function moveItem(uid: string, direction: 'up' | 'down') {
    const index = items.value.findIndex(i => i.uid === uid)
    if (index === -1) {
      return
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= items.value.length) {
      return
    }
    const current = items.value[index]!
    const target = items.value[targetIndex]!
    if (current.status !== 'queued' || target.status !== 'queued') {
      return
    }
    items.value.splice(index, 1)
    items.value.splice(targetIndex, 0, current)
  }

  function clearCompleted() {
    items.value = items.value.filter(item => item.status !== 'completed')
  }

  onBeforeUnmount(() => {
    if (activeRequest) {
      abortReason = 'cancel'
      activeRequest.abort()
    }
  })

  return {
    items,
    uploadProgress,
    isUploading,
    isPaused,
    isPreparing,
    hasResumable,
    hasCompleted,
    transferRate,
    overallProgress,
    etaSeconds,
    addFiles,
    pause,
    resume,
    resumeItem,
    cancelItem,
    cancelAll,
    removeItem,
    moveItem,
    clearCompleted,
  }
}
