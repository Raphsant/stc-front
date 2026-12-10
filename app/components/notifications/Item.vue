<script setup lang="ts">
import { formatAgo, type Severity } from '#shared/notifications'

// One row of the bell panel or of /notifications: a single notification, or a
// collapsed group of one kind (`count` set).
defineProps<{
  icon: string
  severity: Severity
  title: string
  body?: string
  at: string
  unread?: boolean
  count?: number
}>()
defineEmits<{ (e: 'open'): void }>()
</script>

<template>
  <button type="button" class="ni" :class="[severity, { unread }]" @click="$emit('open')">
    <span class="ni-icon">
      <UIcon :name="icon" class="w-4 h-4" />
    </span>
    <span class="ni-main">
      <span class="ni-title">
        {{ title }}
        <span v-if="count" class="ni-count stc-mono">{{ count > 99 ? '99+' : count }}</span>
      </span>
      <span v-if="body" class="ni-body">{{ body }}</span>
      <span class="ni-time">{{ count ? `última ${formatAgo(at)}` : formatAgo(at) }}</span>
    </span>
    <span v-if="unread" class="ni-dot" aria-label="Sin leer" />
  </button>
</template>

<style scoped>
.ni {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  width: 100%;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: transparent;
  border: none;
  text-align: left;
  cursor: pointer;
  color: var(--dim);
  transition: background .14s;
}
.ni:hover { background: rgba(255,255,255,.04); }
html:not(.dark) .ni:hover { background: rgba(0,0,0,.04); }

.ni-icon {
  flex-shrink: 0;
  width: 30px; height: 30px;
  border-radius: var(--r-xs);
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
}
.ni.critical .ni-icon { color: var(--red);  background: var(--red-dim);  border-color: var(--red-line); }
.ni.warning  .ni-icon { color: var(--gold-soft); background: var(--gold-wash); border-color: var(--gold-ring); }
.ni.info     .ni-icon { color: var(--blue); background: var(--blue-dim); border-color: var(--blue-line); }

.ni-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ni-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
  line-height: 1.3;
}
.ni.unread .ni-title { font-weight: 600; }
.ni-count {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 99px;
  border: 1px solid var(--line-2);
  color: var(--dim);
}
.ni-body {
  font-size: 12px;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.ni-time { font-size: 11px; color: var(--faint); }
.ni-dot {
  flex-shrink: 0;
  width: 7px; height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--gold);
}
</style>
