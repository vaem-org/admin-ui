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
const authStore = useAuthStore()
const api = useAPI()
const route = useRoute()

const error = ref(false)
const defaultRoute = '/assets'

onMounted(async () => {
  try {
    const token = (await api<{ access_token: string }>('/auth/google', {
      method: 'POST',
      body: {
        code: route.query.code,
        redirect_uri: authStore.getRedirectUri(),
      },
    })).access_token

    authStore.setToken(token)
    const redirectTo = sessionStorage.getItem('redirectTo')
    sessionStorage.removeItem('redirectTo')
    navigateTo(redirectTo === '/' || redirectTo === undefined
      ? defaultRoute
      : redirectTo,
    )
  }
  catch (e) {
    console.error(e)
    error.value = true
  }
})
</script>

<template>
  <v-main class="d-flex align-center justify-center fill-height">
    <v-card
      width="380"
      class="pa-6 text-center"
    >
      <div
        v-if="!error"
        class="d-flex flex-column align-center ga-4 py-4"
      >
        <v-progress-circular
          indeterminate
          color="primary"
          size="36"
          width="3"
        />
        <div class="text-body-2 text-medium-emphasis">
          Signing you in…
        </div>
      </div>
      <div
        v-else
        class="d-flex flex-column ga-4"
      >
        <v-alert
          color="error"
          variant="tonal"
          icon="mdi-alert-circle-outline"
          class="text-left"
        >
          Authentication failed. Please try again.
        </v-alert>
        <v-btn
          to="/"
          color="primary"
          variant="flat"
          block
        >
          Retry
        </v-btn>
      </div>
    </v-card>
  </v-main>
</template>
