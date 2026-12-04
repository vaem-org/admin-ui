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
import { useDisplay } from 'vuetify'

const store = useSnackbarStore()
const { xs } = useDisplay()
</script>

<template>
  <v-snackbar
    v-model="store.visible"
    :color="store.type"
    :timeout="store.timeout"
    :multi-line="xs"
    :location="xs ? 'bottom' : 'top'"
    :width="xs ? 'calc(100% - 24px)' : undefined"
    rounded="lg"
  >
    {{ store.message }}
    <template #actions>
      <v-btn
        icon="mdi-close"
        size="small"
        variant="text"
        title="Close"
        @click="store.visible = false"
      />
    </template>
  </v-snackbar>
</template>
