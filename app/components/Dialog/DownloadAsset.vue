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

const props = defineProps<{
  item: Asset
}>()

const model = defineModel<boolean>({
  required: true,
})

const sign = useSign()

type DownloadFormat = 'mp4' | 'ts'

const formatOptions: {
  value: DownloadFormat
  title: string
  description: string
}[] = [
  {
    value: 'mp4',
    title: 'MP4 (.mp4)',
    description: 'Recommended for playback in QuickTime Player, Windows Media Player, and browsers.',
  },
  {
    value: 'ts',
    title: 'MPEG-TS (.ts)',
    description: 'Recommended for editing in Adobe Premiere Pro and other NLEs.',
  },
]

const format = ref<DownloadFormat>('mp4')
const downloading = ref(false)

watch(model, (value) => {
  if (!value) {
    return
  }

  format.value = 'mp4'
})

async function submit() {
  downloading.value = true
  try {
    location.href = await sign(`assets/${props.item._id}/download?format=${format.value}`)
    model.value = false
  }
  finally {
    downloading.value = false
  }
}
</script>

<template>
  <v-dialog
    v-model="model"
    width="520"
  >
    <v-card>
      <v-card-title class="d-flex align-center justify-space-between">
        <span class="text-truncate">Download <em>{{ item.title }}</em></span>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          @click="model = false"
        />
      </v-card-title>
      <v-divider />
      <v-form @submit.prevent="submit">
        <v-card-text>
          <v-radio-group
            v-model="format"
            label="Select format"
            hide-details
          >
            <v-radio
              v-for="option of formatOptions"
              :key="option.value"
              :value="option.value"
              class="mb-2"
            >
              <template #label>
                <div class="d-flex flex-column py-1">
                  <span class="font-weight-medium text-high-emphasis">{{ option.title }}</span>
                  <span class="text-caption text-medium-emphasis">{{ option.description }}</span>
                </div>
              </template>
            </v-radio>
          </v-radio-group>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn
            variant="text"
            :disabled="downloading"
            @click="model = false"
          >
            Cancel
          </v-btn>
          <v-btn
            type="submit"
            color="primary"
            variant="flat"
            prepend-icon="mdi-download-outline"
            :loading="downloading"
          >
            Download
          </v-btn>
        </v-card-actions>
      </v-form>
    </v-card>
  </v-dialog>
</template>
