<script setup lang="ts">
import { computed, ref } from 'vue'
import type { NoteTreeNode } from '../../../shared/types'

const props = defineProps<{
  node: NoteTreeNode
  depth: number
  selectedPath: string | null
}>()

const emit = defineEmits<{
  select: [node: NoteTreeNode, openInNewTab: boolean]
  rename: [node: NoteTreeNode]
  delete: [node: NoteTreeNode]
  createNote: [node: NoteTreeNode]
}>()

const expanded = ref(true)

const mainButtonTitle = computed(() =>
  props.node.type === 'file'
    ? `${props.node.path}\n按住 Ctrl 点击可在新标签页打开`
    : props.node.path
)

function handleMainClick(event: MouseEvent): void {
  if (props.node.type === 'folder') {
    expanded.value = !expanded.value
  } else {
    emit('select', props.node, event.ctrlKey || event.metaKey)
  }
}

function handleChildSelect(node: NoteTreeNode, openInNewTab: boolean): void {
  emit('select', node, openInNewTab)
}
</script>

<template>
  <li class="tree-node">
    <div
      class="tree-row"
      :class="{ 'tree-row--active': node.type === 'file' && node.path === selectedPath }"
      :style="{ paddingLeft: `${8 + depth * 14}px` }"
    >
      <button
        class="tree-row__main"
        type="button"
        :title="mainButtonTitle"
        @click="handleMainClick"
      >
        <svg
          v-if="node.type === 'folder'"
          class="tree-caret"
          :class="{ 'tree-caret--open': expanded }"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
        <svg v-if="node.type === 'folder'" class="tree-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10Z"
          />
        </svg>
        <svg v-else class="tree-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
          <path d="M14 3v5h5" />
        </svg>
        <span class="tree-name">{{ node.name }}</span>
      </button>
      <span class="tree-actions">
        <button
          v-if="node.type === 'folder'"
          class="tree-action"
          type="button"
          title="在此文件夹新建笔记"
          aria-label="在此文件夹新建笔记"
          @click="emit('createNote', node)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button
          class="tree-action"
          type="button"
          title="重命名"
          aria-label="重命名"
          @click="emit('rename', node)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3Z" />
            <path d="m13.5 7.5 3 3" />
          </svg>
        </button>
        <button
          class="tree-action tree-action--danger"
          type="button"
          title="删除"
          aria-label="删除"
          @click="emit('delete', node)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16" />
            <path d="M9 7V4h6v3" />
            <path d="m6 7 1 13h10l1-13" />
            <path d="M10 11v6M14 11v6" />
          </svg>
        </button>
      </span>
    </div>

    <ul v-if="node.type === 'folder' && expanded && node.children?.length" class="tree-children">
      <FileTreeNode
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        :selected-path="selectedPath"
        @select="handleChildSelect"
        @rename="emit('rename', $event)"
        @delete="emit('delete', $event)"
        @create-note="emit('createNote', $event)"
      />
    </ul>
  </li>
</template>

<style scoped>
.tree-node {
  list-style: none;
}

.tree-children {
  margin: 0;
  padding: 0;
}

.tree-row {
  display: flex;
  align-items: center;
  padding-right: 4px;
  border-radius: 5px;
}

.tree-row:hover {
  background-color: #2e2e2e;
}

.tree-row--active,
.tree-row--active:hover {
  background-color: #353535;
}

.tree-row__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 0;
  border: none;
  background-color: transparent;
  color: #c8c8c8;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}

.tree-row--active .tree-row__main {
  color: #f0f0f0;
}

.tree-caret,
.tree-icon,
.tree-action svg {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tree-caret {
  width: 12px;
  height: 12px;
  color: #7a7a7a;
  stroke-width: 2;
  transition: transform 0.15s;
}

.tree-caret--open {
  transform: rotate(90deg);
}

.tree-icon {
  width: 15px;
  height: 15px;
  color: #8a8a8a;
  stroke-width: 1.7;
}

.tree-row:hover .tree-icon {
  color: #b8b8b8;
}

.tree-row--active .tree-icon {
  color: #b39bff;
}

.tree-actions {
  flex: none;
  display: none;
  align-items: center;
  gap: 2px;
}

.tree-row:hover .tree-actions,
.tree-row--active .tree-actions {
  display: flex;
}

.tree-action {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background-color: transparent;
  color: #8a8a8a;
  cursor: pointer;
}

.tree-action svg {
  width: 12px;
  height: 12px;
  stroke-width: 2;
}

.tree-action:hover {
  background-color: #444444;
  color: #e6e6e6;
}

.tree-action--danger:hover {
  background-color: #4a3535;
  color: #e08a8a;
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
