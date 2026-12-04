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
import '@vaem/player/style.css'

const authStore = useAuthStore()
const route = useRoute()
const theme = useTheme()
const { smAndDown } = useDisplay()
const config = useRuntimeConfig()

await authStore.initialise()

if (!authStore.token && route.name !== 'login') {
  await authStore.login()
}
else if (route.fullPath === '/') {
  await navigateTo('/assets')
}

const savedTheme = useLocalStorage('vaem-theme', 'vaemDark')
watch(savedTheme, (value) => {
  theme.change(value)
}, {
  immediate: true,
})

function toggleTheme() {
  savedTheme.value = savedTheme.value === 'vaemDark' ? 'vaemLight' : 'vaemDark'
}

const isDark = computed(() => theme.global.current.value.dark)

const mainDrawer = ref(!smAndDown.value)
const rail = useLocalStorage('vaem-nav-rail', false)

const items: {
  title: string
  to: string
  icon: string
}[] = [
  {
    title: 'Assets',
    icon: 'mdi-video-outline',
    to: '/assets',
  },
  {
    title: 'Uploads',
    icon: 'mdi-cloud-upload-outline',
    to: '/uploads',
  },
  ...config.public.showDownloads
    ? [
        {
          title: 'Downloads',
          icon: 'mdi-cloud-download-outline',
          to: '/downloads',
        },
      ]
    : [],
]
</script>

<template>
  <v-app v-if="authStore.token || route.name === 'login'">
    <c-snackbar />
    <dialog-confirm />
    <v-navigation-drawer
      v-if="route.name !== 'login'"
      v-model="mainDrawer"
      :rail="rail && !smAndDown"
      location="start"
      width="240"
      border="e"
      class="vaem-sidebar"
    >
      <div class="d-flex align-center justify-space-between px-3 py-4">
        <div
          class="d-flex align-center overflow-hidden"
          :class="{ 'justify-center w-100': rail && !smAndDown }"
        >
          <c-vaem-logo
            :icon-only="rail && !smAndDown"
            :height="rail && !smAndDown ? 32 : 44"
            class="cursor-pointer"
            @click="rail = false"
          />
        </div>
        <v-btn
          v-if="!smAndDown && !rail"
          icon="mdi-chevron-left"
          variant="text"
          size="small"
          density="comfortable"
          title="Collapse sidebar"
          @click="rail = true"
        />
      </div>

      <v-divider class="mx-3 mb-2" />

      <div
        v-if="!rail || smAndDown"
        class="text-overline text-medium-emphasis px-4 pt-1 pb-1"
      >
        Library
      </div>

      <v-list
        nav
        class="px-2"
      >
        <v-list-item
          v-for="item of items"
          :key="item.to"
          :to="item.to"
          :title="item.title"
          :prepend-icon="item.icon"
          color="primary"
          rounded="lg"
          class="mb-1"
        />
      </v-list>

      <template #append>
        <v-divider class="mx-3" />
        <div class="pa-2 d-flex flex-column ga-1">
          <v-btn
            v-if="!smAndDown && rail"
            icon="mdi-chevron-right"
            variant="text"
            size="small"
            class="mx-auto"
            title="Expand sidebar"
            @click="rail = false"
          />
          <v-btn
            :block="!rail || smAndDown"
            :icon="rail && !smAndDown ? (isDark ? 'mdi-weather-sunny' : 'mdi-weather-night') : undefined"
            :prepend-icon="!rail || smAndDown ? (isDark ? 'mdi-weather-sunny' : 'mdi-weather-night') : undefined"
            variant="text"
            size="small"
            class="justify-start"
            :class="{ 'mx-auto justify-center': rail && !smAndDown }"
            :title="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleTheme"
          >
            <template v-if="!rail || smAndDown">
              {{ isDark ? 'Light mode' : 'Dark mode' }}
            </template>
          </v-btn>
        </div>
      </template>
    </v-navigation-drawer>

    <v-app-bar
      v-if="route.name !== 'login' && smAndDown"
      flat
      border="b"
      density="comfortable"
    >
      <template #prepend>
        <v-app-bar-nav-icon @click="mainDrawer = !mainDrawer" />
      </template>
      <v-app-bar-title>
        <c-vaem-logo :height="30" />
      </v-app-bar-title>
    </v-app-bar>

    <nuxt-page />
  </v-app>
</template>
