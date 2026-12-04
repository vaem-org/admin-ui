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

import { defineVuetifyConfiguration } from 'vuetify-nuxt-module/custom-configuration'

export default defineVuetifyConfiguration({
  theme: {
    defaultTheme: 'vaemDark',
    themes: {
      vaemDark: {
        dark: true,
        colors: {
          'background': '#0B0D12',
          'surface': '#12151E',
          'surface-bright': '#1E2332',
          'surface-light': '#181D29',
          'surface-variant': '#1B2130',
          'on-background': '#F1F5F9',
          'on-surface': '#E2E8F0',
          'on-surface-variant': '#94A3B8',
          'primary': '#6366F1',
          'primary-darken-1': '#4F46E5',
          'secondary': '#06B6D4',
          'success': '#22C55E',
          'warning': '#F59E0B',
          'error': '#EF4444',
          'info': '#38BDF8',
        },
        variables: {
          'border-color': '#94A3B8',
          'border-opacity': 0.14,
          'high-emphasis-opacity': 0.94,
          'medium-emphasis-opacity': 0.68,
          'disabled-opacity': 0.38,
          'hover-opacity': 0.06,
          'focus-opacity': 0.12,
          'selected-opacity': 0.12,
          'activated-opacity': 0.14,
        },
      },
      vaemLight: {
        dark: false,
        colors: {
          'background': '#F8FAFC',
          'surface': '#FFFFFF',
          'surface-bright': '#FFFFFF',
          'surface-light': '#F1F5F9',
          'surface-variant': '#E2E8F0',
          'on-background': '#0F172A',
          'on-surface': '#1E293B',
          'on-surface-variant': '#64748B',
          'primary': '#4F46E5',
          'primary-darken-1': '#4338CA',
          'secondary': '#0891B2',
          'success': '#16A34A',
          'warning': '#D97706',
          'error': '#DC2626',
          'info': '#0284C7',
        },
      },
    },
  },
  date: {
    adapter: 'dayjs',
  },
  defaults: {
    VBtn: {
      rounded: 'lg',
    },
    VCard: {
      rounded: 'xl',
      elevation: 0,
      border: true,
    },
    VDialog: {
      scrim: '#05070B',
    },
    VTextField: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VTextarea: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VSelect: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VCombobox: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VAutocomplete: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VFileInput: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VNumberInput: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VMaskInput: {
      variant: 'outlined',
      density: 'compact',
      rounded: 'lg',
      color: 'primary',
    },
    VSwitch: {
      color: 'primary',
      density: 'compact',
      inset: true,
    },
    VChip: {
      rounded: 'lg',
      size: 'small',
    },
    VList: {
      density: 'compact',
    },
    VTooltip: {
      location: 'top',
    },
  },
})
