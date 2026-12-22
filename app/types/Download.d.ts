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

export type DownloadLinkType
  = | 'aspera'
    | 'myairbridge'
    | 'wetransfer'
    | 'youtube'
    | 'vimeo'
    | 'url'

export type DownloadJobStatus
  = | 'queued'
    | 'extracting'
    | 'downloading'
    | 'completed'
    | 'failed'
    | 'cancelled'

export interface AsperaPath {
  source: string
  destination?: string
}

export interface AsperaTransferSpec {
  remote_host?: string
  remote_user?: string
  user?: string
  remote_password?: string
  ssh_port?: number
  fasp_port?: number
  paths?: AsperaPath[]
  token?: string
  cookie?: string
  cipher?: string
  rate_policy?: string
  target_rate_kbps?: number
  [key: string]: unknown
}

export interface DownloadProgress {
  percent: number
  file?: string
  transferred?: string
  rate?: string
  eta?: string
  raw?: string
}

export interface DownloadJob {
  id: string
  type: DownloadLinkType
  url?: string
  specs: AsperaTransferSpec[]
  destinationDir: string
  status: DownloadJobStatus
  progress: DownloadProgress | null
  error?: string
  createdAt: string
  startedAt?: string
  completedAt?: string
}

export interface EnqueueDownloadInput {
  url?: string
  type?: DownloadLinkType
  spec?: AsperaTransferSpec
  specs?: AsperaTransferSpec[]
  destinationDir?: string
  cookies?: string
  password?: string
}

export interface QueueStats {
  total: number
  queued: number
  extracting: number
  downloading: number
  completed: number
  failed: number
  cancelled: number
  active: number
  maxConcurrent: number
  paused: boolean
}

export interface DownloadsListResponse {
  downloads: DownloadJob[]
  stats: QueueStats
}

export interface ClearFinishedResponse {
  removed: number
  stats: QueueStats
}
