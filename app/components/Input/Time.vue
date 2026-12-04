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
const props = withDefaults(defineProps<{
  label: string
  allowNegative?: boolean
}>(), {
  allowNegative: false,
})

const model = defineModel<string>({
  required: true,
})

const positiveMask = '##:##:##.##'
const negativeMask = {
  mask: 'S##:##:##.##',
  tokens: {
    S: {
      pattern: /-/,
    },
  },
}

const isNegative = computed(() => props.allowNegative && Boolean(model.value?.startsWith('-')))
const mask = computed(() => isNegative.value ? negativeMask : positiveMask)

watch(() => props.allowNegative, (allowed) => {
  if (!allowed && model.value?.startsWith('-')) {
    model.value = model.value.slice(1)
  }
})

function formatMasked(raw: string, negative: boolean): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  let result = negative ? '-' : ''
  for (let i = 0; i < digits.length; i++) {
    result += digits[i]
    if (i === 1 || i === 3) {
      result += ':'
    }
    else if (i === 5) {
      result += '.'
    }
  }
  return result
}

function setCaret(input: HTMLInputElement, start: number, end = start) {
  nextTick(() => {
    input.setSelectionRange(start, end)
  })
}

function onKeydownCapture(e: KeyboardEvent) {
  if (!props.allowNegative || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
    return
  }
  if (!(e.target instanceof HTMLInputElement)) {
    return
  }

  const input = e.target
  const start = input.selectionStart ?? 0
  const end = input.selectionEnd ?? 0
  const hasSelection = start !== end
  const value = input.value

  if (e.key === '-') {
    e.preventDefault()
    e.stopPropagation()

    if (hasSelection && start === 0) {
      model.value = formatMasked(value.slice(end), true)
      setCaret(input, 1)
    }
    else if (!isNegative.value) {
      model.value = `-${value}`
      setCaret(input, start + 1, end + 1)
    }
    return
  }

  if (e.key === '+' && isNegative.value) {
    e.preventDefault()
    e.stopPropagation()
    model.value = value.slice(1)
    setCaret(input, Math.max(0, start - 1), Math.max(0, end - 1))
    return
  }

  if (!isNegative.value) {
    return
  }

  if (
    (e.key === 'Backspace' && ((!hasSelection && start === 1) || (hasSelection && start === 0)))
    || (e.key === 'Delete' && start === 0)
  ) {
    e.preventDefault()
    e.stopPropagation()
    model.value = hasSelection
      ? formatMasked(value.slice(end), false)
      : value.slice(1)
    setCaret(input, 0)
    return
  }

  if (hasSelection && start === 0 && /^[0-9]$/.test(e.key)) {
    e.preventDefault()
    e.stopPropagation()
    model.value = formatMasked(e.key + value.slice(end), false)
    setCaret(input, 1)
  }
}

function onPasteCapture(e: ClipboardEvent) {
  if (!props.allowNegative || e.defaultPrevented || !(e.target instanceof HTMLInputElement)) {
    return
  }

  const pasted = e.clipboardData?.getData('text')
  if (!pasted) {
    return
  }

  e.preventDefault()
  e.stopPropagation()

  const input = e.target
  const start = input.selectionStart ?? 0
  const end = input.selectionEnd ?? 0
  const before = input.value.slice(0, start)
  const after = input.value.slice(end)
  const trimmed = pasted.trim()
  const combined = before + trimmed + after
  const nextNegative = combined.startsWith('-')

  model.value = formatMasked(combined, nextNegative)
  const caret = formatMasked(before + trimmed, nextNegative).length
  setCaret(input, caret)
}

function onCutCapture(e: ClipboardEvent) {
  if (!props.allowNegative || !isNegative.value || e.defaultPrevented || !(e.target instanceof HTMLInputElement)) {
    return
  }

  const input = e.target
  const start = input.selectionStart ?? 0
  const end = input.selectionEnd ?? 0
  if (start !== 0 || start === end) {
    return
  }

  e.preventDefault()
  e.stopPropagation()
  e.clipboardData?.setData('text/plain', input.value.slice(start, end))
  model.value = formatMasked(input.value.slice(end), false)
  setCaret(input, 0)
}
</script>

<template>
  <v-mask-input
    v-model="model"
    :mask="mask"
    placeholder="##:##:##.##"
    return-masked-value
    :label="label"
    v-bind="$attrs"
    @keydown.capture="onKeydownCapture"
    @paste.capture="onPasteCapture"
    @cut.capture="onCutCapture"
  />
</template>
