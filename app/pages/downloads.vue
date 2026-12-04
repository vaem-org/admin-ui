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
import { FetchError } from 'ofetch'

import type {
  ClearFinishedResponse,
  DownloadJob,
  DownloadJobStatus,
  DownloadLinkType,
  DownloadsListResponse,
  QueueStats,
} from '~/types/Download.js'

const api = useAPI()
const snackbarStore = useSnackbarStore()
const confirm = useConfirm()
const visibility = useDocumentVisibility()

type StatusFilter = 'all' | 'active' | 'queued' | 'completed' | 'failed'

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

const STATUS_RANK: Record<DownloadJobStatus, number> = {
  downloading: 0,
  extracting: 1,
  queued: 2,
  failed: 3,
  cancelled: 4,
  completed: 5,
}

const headers: DataTableHeader[] = [
  {
    title: 'Download',
    value: 'title',
    sortable: false,
    width: '38%',
  },
  {
    title: 'Type',
    value: 'type',
    sortable: false,
    nowrap: true,
  },
  {
    title: 'Status',
    value: 'status',
    sortable: false,
    nowrap: true,
  },
  {
    title: 'Progress',
    value: 'progress',
    sortable: false,
    minWidth: '200px',
  },
  {
    title: 'Added',
    value: 'createdAt',
    sortable: false,
    nowrap: true,
  },
  {
    title: '',
    value: 'actions',
    sortable: false,
    align: 'end',
    nowrap: true,
  },
]

const defaultStats = (): QueueStats => ({
  total: 0,
  queued: 0,
  extracting: 0,
  downloading: 0,
  completed: 0,
  failed: 0,
  cancelled: 0,
  active: 0,
  maxConcurrent: 1,
  paused: false,
})

const jobs = ref<DownloadJob[]>([])
const stats = ref<QueueStats>(defaultStats())
const loading = ref(false)
const loadError = ref<string | null>(null)

const urlInput = ref('')
const selectedType = ref<DownloadLinkType | ''>('')
const urlError = ref<string | null>(null)
const submitting = ref(false)

const statusFilter = ref<StatusFilter>('all')
const search = ref('')
const togglingPause = ref(false)
const clearingFinished = ref(false)
const busyJobs = ref<Record<string, boolean>>({})

function getErrorMessage(error: unknown, fallback = 'An error occurred'): string {
  if (error instanceof FetchError) {
    return error.response?._data?.error
      ?? error.response?._data?.message
      ?? error.message
      ?? fallback
  }
  return error instanceof Error ? error.message : fallback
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

const typeHint = computed(() => {
  if (selectedType.value) {
    return `Override: ${LINK_TYPE_LABELS[selectedType.value]}`
  }
  const trimmed = urlInput.value.trim()
  const guessed = trimmed ? guessLinkTypeFromUrl(trimmed) : null
  return guessed ? `Detected: ${LINK_TYPE_LABELS[guessed]}` : 'Auto-detected from URL'
})

function validateUrlField(allowEmpty = false): boolean {
  const trimmed = urlInput.value.trim()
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
  if (urlError.value && isValidHttpUrl(urlInput.value.trim())) {
    urlError.value = null
  }
}

function onUrlBlur() {
  if (urlInput.value.trim()) {
    validateUrlField(true)
  }
}

const finishedCount = computed(() => stats.value.completed + stats.value.failed + stats.value.cancelled)

const filterOptions = computed<{ value: StatusFilter, label: string, count: number | string }[]>(() => [
  { value: 'all', label: 'All', count: stats.value.total },
  { value: 'active', label: 'Active', count: `${stats.value.active}/${stats.value.maxConcurrent}` },
  { value: 'queued', label: 'Queued', count: stats.value.queued },
  { value: 'completed', label: 'Completed', count: stats.value.completed },
  { value: 'failed', label: 'Failed / Cancelled', count: stats.value.failed + stats.value.cancelled },
])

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

function matchesStatusFilter(job: DownloadJob): boolean {
  switch (statusFilter.value) {
    case 'active':
      return job.status === 'extracting' || job.status === 'downloading'
    case 'queued':
      return job.status === 'queued'
    case 'completed':
      return job.status === 'completed'
    case 'failed':
      return job.status === 'failed' || job.status === 'cancelled'
    default:
      return true
  }
}

const filteredJobs = computed(() => {
  const query = search.value.trim().toLowerCase()
  return [...jobs.value]
    .filter(matchesStatusFilter)
    .filter((job) => {
      if (!query) {
        return true
      }
      const title = getJobDisplayTitle(job).toLowerCase()
      const url = (job.url ?? '').toLowerCase()
      const typeLabel = (LINK_TYPE_LABELS[job.type] ?? job.type).toLowerCase()
      return title.includes(query) || url.includes(query) || typeLabel.includes(query)
    })
    .sort((a, b) => {
      const rankDiff = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)
      if (rankDiff !== 0) {
        return rankDiff
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })
})

function statusColor(status: DownloadJobStatus): string | undefined {
  switch (status) {
    case 'downloading':
      return 'primary'
    case 'extracting':
      return 'info'
    case 'queued':
      return 'warning'
    case 'completed':
      return 'success'
    case 'failed':
      return 'error'
    default:
      return undefined
  }
}

function statusIcon(status: DownloadJobStatus): string {
  switch (status) {
    case 'downloading':
      return 'mdi-download-outline'
    case 'extracting':
      return 'mdi-magnify-scan'
    case 'queued':
      return 'mdi-clock-outline'
    case 'completed':
      return 'mdi-check-circle-outline'
    case 'failed':
      return 'mdi-alert-circle-outline'
    case 'cancelled':
      return 'mdi-cancel'
  }
}

function typeColor(type: DownloadLinkType): string | undefined {
  switch (type) {
    case 'aspera':
      return 'primary'
    case 'youtube':
      return 'error'
    case 'vimeo':
      return 'info'
    case 'wetransfer':
      return 'secondary'
    case 'myairbridge':
      return 'warning'
    default:
      return undefined
  }
}

function progressValue(job: DownloadJob): number {
  if (job.status === 'completed') {
    return 100
  }
  return Math.max(0, Math.min(100, Math.round(job.progress?.percent ?? 0)))
}

function progressDetails(job: DownloadJob): { left: string, right: string } {
  if (job.status === 'extracting') {
    const label = job.type && job.type !== 'aspera'
      ? 'Preparing download…'
      : 'Extracting transfer spec…'
    return { left: label, right: '' }
  }
  if (job.status === 'queued') {
    return { left: stats.value.paused ? 'Queued (paused)' : 'Waiting in queue…', right: '' }
  }
  if (job.status === 'completed') {
    const transferred = job.progress?.transferred ? ` • ${job.progress.transferred}` : ''
    return { left: `100%${transferred}`, right: 'Completed' }
  }
  if (job.status === 'cancelled') {
    return { left: 'Cancelled', right: '' }
  }
  if (job.status === 'failed') {
    const pct = job.progress?.percent
    return { left: typeof pct === 'number' ? `Stopped at ${Math.round(pct)}%` : 'Failed', right: '' }
  }

  const leftParts = [`${progressValue(job)}%`]
  if (job.progress?.transferred) {
    leftParts.push(job.progress.transferred)
  }

  const rightParts: string[] = []
  if (job.progress?.rate) {
    rightParts.push(job.progress.rate)
  }
  if (job.progress?.eta) {
    rightParts.push(`ETA ${job.progress.eta}`)
  }

  return {
    left: leftParts.join(' • '),
    right: rightParts.join(' • '),
  }
}

function showProgressBar(job: DownloadJob): boolean {
  return job.status === 'extracting'
    || job.status === 'downloading'
    || job.status === 'completed'
    || (job.status === 'failed' && job.progress !== null)
}

function isCancelable(job: DownloadJob): boolean {
  return job.status === 'queued' || job.status === 'extracting' || job.status === 'downloading'
}

function isRetryable(job: DownloadJob): boolean {
  return job.status === 'failed' || job.status === 'cancelled'
}

let pollTimer: ReturnType<typeof setTimeout> | undefined

function schedulePoll() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
  if (visibility.value === 'hidden') {
    return
  }
  const hasActiveWork = stats.value.active > 0 || (stats.value.queued > 0 && !stats.value.paused)
  const delay = hasActiveWork ? 2000 : 10000
  pollTimer = setTimeout(() => {
    void fetchDownloads(false)
  }, delay)
}

async function fetchDownloads(showLoader = true) {
  if (showLoader) {
    loading.value = true
  }
  try {
    const data = await api<DownloadsListResponse>('downloads/downloads')
    jobs.value = data.downloads ?? []
    stats.value = data.stats ?? defaultStats()
    loadError.value = null
  }
  catch (error) {
    loadError.value = getErrorMessage(error, 'Could not load download queue')
  }
  finally {
    loading.value = false
    schedulePoll()
  }
}

async function addDownload() {
  if (!validateUrlField(false)) {
    return
  }

  const url = urlInput.value.trim()
  const payload: { url: string, type?: DownloadLinkType } = { url }
  if (selectedType.value) {
    payload.type = selectedType.value
  }

  submitting.value = true
  try {
    const job = await api<DownloadJob>('downloads/downloads', {
      method: 'POST',
      body: payload,
    })
    urlInput.value = ''
    selectedType.value = ''
    urlError.value = null
    snackbarStore.setSuccess(`Added ${getJobDisplayTitle(job)} to the download queue`)
    await fetchDownloads(false)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to add download'))
  }
  finally {
    submitting.value = false
  }
}

async function togglePause() {
  togglingPause.value = true
  const endpoint = stats.value.paused ? 'downloads/queue/resume' : 'downloads/queue/pause'
  try {
    const updatedStats = await api<QueueStats>(endpoint, {
      method: 'POST',
    })
    stats.value = updatedStats
    snackbarStore.setInfo(updatedStats.paused ? 'Download queue paused' : 'Download queue resumed')
    schedulePoll()
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to update queue state'))
  }
  finally {
    togglingPause.value = false
  }
}

async function clearFinished() {
  if (!(await confirm('Clear finished downloads', `Remove ${finishedCount.value} finished download${finishedCount.value === 1 ? '' : 's'} from the queue?`))) {
    return
  }

  clearingFinished.value = true
  try {
    const result = await api<ClearFinishedResponse>('downloads/downloads', {
      method: 'DELETE',
    })
    stats.value = result.stats
    snackbarStore.setSuccess(`Cleared ${result.removed} finished download${result.removed === 1 ? '' : 's'}`)
    await fetchDownloads(false)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to clear finished downloads'))
  }
  finally {
    clearingFinished.value = false
  }
}

async function cancelJob(job: DownloadJob) {
  busyJobs.value[job.id] = true
  try {
    await api<DownloadJob>(`downloads/downloads/${encodeURIComponent(job.id)}/cancel`, {
      method: 'POST',
    })
    await fetchDownloads(false)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to cancel download'))
  }
  finally {
    busyJobs.value[job.id] = false
  }
}

async function retryJob(job: DownloadJob) {
  busyJobs.value[job.id] = true
  try {
    await api<DownloadJob>(`downloads/downloads/${encodeURIComponent(job.id)}/retry`, {
      method: 'POST',
    })
    await fetchDownloads(false)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to retry download'))
  }
  finally {
    busyJobs.value[job.id] = false
  }
}

async function removeJob(job: DownloadJob) {
  if (!(await confirm('Remove download', `Are you sure you want to remove "${getJobDisplayTitle(job)}"?`))) {
    return
  }

  busyJobs.value[job.id] = true
  try {
    await api(`downloads/downloads/${encodeURIComponent(job.id)}`, {
      method: 'DELETE',
    })
    await fetchDownloads(false)
  }
  catch (error) {
    snackbarStore.setError(getErrorMessage(error, 'Failed to remove download'))
  }
  finally {
    busyJobs.value[job.id] = false
  }
}

watch(visibility, (current) => {
  if (current === 'visible') {
    void fetchDownloads(false)
  }
  else if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
})

onUnmounted(() => {
  if (pollTimer) {
    clearTimeout(pollTimer)
  }
})

await fetchDownloads()
</script>

<template>
  <v-main class="fill-height">
    <div class="pa-4 pa-md-6">
      <div class="d-flex flex-column ga-4">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3">
          <div>
            <div class="d-flex align-center ga-3">
              <h1
                class="text-h5 font-weight-bold"
                style="letter-spacing: -0.02em;"
              >
                Downloads
              </h1>
              <v-chip
                size="small"
                variant="tonal"
                color="primary"
                class="tabular-nums font-weight-medium"
              >
                {{ stats.total }}
              </v-chip>
              <v-chip
                v-if="stats.paused"
                size="small"
                variant="tonal"
                color="warning"
                prepend-icon="mdi-pause-circle-outline"
              >
                Paused
              </v-chip>
            </div>
            <p class="text-body-2 text-medium-emphasis mt-1 mb-0">
              Manage Aspera, MyAirbridge, WeTransfer, YouTube, Vimeo, and direct URL downloads.
            </p>
          </div>
          <div class="d-flex flex-wrap align-center ga-2">
            <v-btn
              :color="stats.paused ? 'warning' : undefined"
              :variant="stats.paused ? 'tonal' : 'outlined'"
              :prepend-icon="stats.paused ? 'mdi-play-outline' : 'mdi-pause'"
              :loading="togglingPause"
              :aria-pressed="stats.paused"
              @click="togglePause"
            >
              {{ stats.paused ? 'Resume queue' : 'Pause queue' }}
            </v-btn>
            <v-btn
              variant="outlined"
              prepend-icon="mdi-broom"
              :disabled="finishedCount === 0"
              :loading="clearingFinished"
              @click="clearFinished"
            >
              Clear finished
            </v-btn>
          </div>
        </div>

        <v-card class="pa-4">
          <v-form
            aria-label="Add download"
            @submit.prevent="addDownload"
          >
            <div class="d-flex flex-wrap align-start ga-3">
              <v-text-field
                v-model="urlInput"
                label="Download URL"
                name="url"
                type="url"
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
                class="flex-grow-1"
                style="min-width: 260px;"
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
                style="min-width: 190px; max-width: 220px;"
              />
              <v-btn
                type="submit"
                color="primary"
                variant="flat"
                prepend-icon="mdi-plus"
                height="40"
                :loading="submitting"
                :disabled="submitting"
              >
                Add to queue
              </v-btn>
            </div>
          </v-form>
        </v-card>

        <v-alert
          v-if="loadError"
          type="error"
          variant="tonal"
          rounded="lg"
          density="compact"
        >
          {{ loadError }}
        </v-alert>

        <v-card class="overflow-hidden">
          <div class="d-flex flex-wrap align-center justify-space-between ga-3 pa-3 border-b">
            <div
              class="d-flex flex-wrap align-center ga-2"
              role="group"
              aria-label="Filter downloads by status"
            >
              <v-chip
                v-for="option of filterOptions"
                :key="option.value"
                :color="statusFilter === option.value ? 'primary' : undefined"
                :variant="statusFilter === option.value ? 'tonal' : 'outlined'"
                :aria-pressed="statusFilter === option.value"
                class="cursor-pointer"
                @click="statusFilter = option.value"
              >
                {{ option.label }}
                <span class="ml-1 tabular-nums text-medium-emphasis">({{ option.count }})</span>
              </v-chip>
            </div>

            <div class="d-flex align-center ga-2 flex-grow-1 flex-sm-grow-0">
              <v-text-field
                v-model="search"
                type="search"
                prepend-inner-icon="mdi-magnify"
                placeholder="Search…"
                clearable
                hide-details
                style="min-width: 220px; max-width: 300px;"
                class="flex-grow-1"
              />
              <v-btn
                icon="mdi-refresh"
                variant="text"
                size="small"
                density="comfortable"
                :loading="loading"
                title="Refresh"
                @click="fetchDownloads(true)"
              />
            </div>
          </div>

          <v-data-table
            :headers="headers"
            :items="filteredJobs"
            item-value="id"
            :loading="loading"
            :items-per-page="25"
            :mobile-breakpoint="0"
            class="vaem-data-table"
          >
            <template #[`item.title`]="{ item }">
              <div class="py-1">
                <div class="font-weight-medium text-break">
                  {{ getJobDisplayTitle(item) }}
                </div>
                <div
                  v-if="item.url && item.url !== getJobDisplayTitle(item)"
                  class="text-caption text-medium-emphasis text-truncate"
                  style="max-width: 440px;"
                  :title="item.url"
                >
                  {{ item.url }}
                </div>
                <div
                  v-if="item.error"
                  class="text-caption text-error mt-1"
                >
                  {{ item.error }}
                </div>
              </div>
            </template>

            <template #[`item.type`]="{ item }">
              <v-chip
                size="x-small"
                variant="tonal"
                :color="typeColor(item.type)"
              >
                {{ LINK_TYPE_LABELS[item.type] ?? item.type }}
              </v-chip>
            </template>

            <template #[`item.status`]="{ item }">
              <v-chip
                size="x-small"
                variant="tonal"
                :color="statusColor(item.status)"
                :prepend-icon="statusIcon(item.status)"
                class="text-capitalize"
              >
                {{ item.status }}
              </v-chip>
            </template>

            <template #[`item.progress`]="{ item }">
              <div
                class="d-flex flex-column ga-1"
                style="min-width: 180px;"
              >
                <div class="d-flex align-center justify-space-between ga-2 text-caption tabular-nums text-medium-emphasis">
                  <span>{{ progressDetails(item).left }}</span>
                  <span v-if="progressDetails(item).right">{{ progressDetails(item).right }}</span>
                </div>
                <v-progress-linear
                  v-if="showProgressBar(item)"
                  :model-value="progressValue(item)"
                  :indeterminate="item.status === 'extracting'"
                  :color="statusColor(item.status) ?? 'primary'"
                  height="6"
                  rounded="pill"
                />
              </div>
            </template>

            <template #[`item.createdAt`]="{ value }">
              <span class="tabular-nums text-medium-emphasis">
                {{ dayjs(value).format('YYYY-MM-DD HH:mm') }}
              </span>
            </template>

            <template #[`item.actions`]="{ item }">
              <div class="d-flex align-center justify-end ga-1">
                <v-btn
                  v-if="isCancelable(item)"
                  icon="mdi-stop-circle-outline"
                  variant="text"
                  size="small"
                  density="comfortable"
                  color="warning"
                  title="Cancel download"
                  :loading="busyJobs[item.id]"
                  :disabled="busyJobs[item.id]"
                  @click="cancelJob(item)"
                />
                <v-btn
                  v-if="isRetryable(item)"
                  icon="mdi-refresh"
                  variant="text"
                  size="small"
                  density="comfortable"
                  color="primary"
                  title="Retry download"
                  :loading="busyJobs[item.id]"
                  :disabled="busyJobs[item.id]"
                  @click="retryJob(item)"
                />
                <v-btn
                  icon="mdi-trash-can-outline"
                  variant="text"
                  size="small"
                  density="comfortable"
                  color="error"
                  title="Remove download"
                  :loading="busyJobs[item.id]"
                  :disabled="busyJobs[item.id]"
                  @click="removeJob(item)"
                />
              </div>
            </template>

            <template #no-data>
              <div class="py-10 text-center">
                <v-icon
                  icon="mdi-cloud-download-outline"
                  size="40"
                  class="text-medium-emphasis mb-2"
                />
                <div class="text-body-1 font-weight-medium">
                  No downloads in this view
                </div>
                <div class="text-body-2 text-medium-emphasis mt-1">
                  Add an Aspera, MyAirbridge, WeTransfer, YouTube, Vimeo, or direct file URL above to start a download.
                </div>
              </div>
            </template>
          </v-data-table>
        </v-card>
      </div>
    </div>
  </v-main>
</template>
