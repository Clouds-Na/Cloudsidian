<script setup lang="ts">
import { computed } from 'vue'
import 'highlight.js/styles/github-dark.css'
import { renderMarkdown } from '../utils/markdown'

const props = defineProps<{
  source: string
}>()

const html = computed(() => renderMarkdown(props.source))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="markdown-preview" v-html="html"></div>
</template>

<style scoped>
.markdown-preview {
  flex: 1;
  align-self: stretch;
  width: 100%;
  min-height: 0;
  overflow: auto;
  color: #cfcfcf;
  font-size: 15px;
  line-height: 1.8;
  text-align: left;
  user-select: text;
  word-break: break-word;
}

.markdown-preview::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.markdown-preview::-webkit-scrollbar-thumb {
  border-radius: 4px;
  background-color: #3a3a3a;
}

.markdown-preview :deep(:first-child) {
  margin-top: 0;
}

.markdown-preview :deep(:last-child) {
  margin-bottom: 0;
}

.markdown-preview :deep(h1),
.markdown-preview :deep(h2),
.markdown-preview :deep(h3),
.markdown-preview :deep(h4),
.markdown-preview :deep(h5),
.markdown-preview :deep(h6) {
  margin: 1.3em 0 0.6em;
  font-weight: 700;
  line-height: 1.4;
  color: #f0f0f0;
}

.markdown-preview :deep(h1) {
  padding-bottom: 8px;
  border-bottom: 1px solid #333333;
  font-size: 26px;
}

.markdown-preview :deep(h2) {
  padding-bottom: 6px;
  border-bottom: 1px solid #2f2f2f;
  font-size: 21px;
}

.markdown-preview :deep(h3) {
  font-size: 18px;
}

.markdown-preview :deep(h4) {
  font-size: 16px;
}

.markdown-preview :deep(h5) {
  font-size: 14px;
}

.markdown-preview :deep(h6) {
  font-size: 13px;
  color: #b0b0b0;
}

.markdown-preview :deep(p) {
  margin: 0 0 12px;
}

.markdown-preview :deep(strong) {
  color: #f0f0f0;
  font-weight: 600;
}

.markdown-preview :deep(em) {
  font-style: italic;
}

.markdown-preview :deep(del) {
  color: #8a8a8a;
}

.markdown-preview :deep(a) {
  color: #a882ff;
  text-decoration: none;
}

.markdown-preview :deep(a:hover) {
  text-decoration: underline;
}

.markdown-preview :deep(ul),
.markdown-preview :deep(ol) {
  margin: 0 0 12px;
  padding-left: 24px;
}

.markdown-preview :deep(ul) {
  list-style: disc;
}

.markdown-preview :deep(ol) {
  list-style: decimal;
}

.markdown-preview :deep(li) {
  margin: 4px 0;
}

.markdown-preview :deep(li > ul),
.markdown-preview :deep(li > ol) {
  margin: 4px 0 0;
}

.markdown-preview :deep(li::marker) {
  color: #8a8a8a;
}

.markdown-preview :deep(blockquote) {
  margin: 12px 0;
  padding: 6px 14px;
  border-left: 3px solid #7c6ab0;
  border-radius: 0 6px 6px 0;
  background-color: rgba(168, 130, 255, 0.07);
  color: #a8a8a8;
}

.markdown-preview :deep(code) {
  padding: 2px 5px;
  border-radius: 4px;
  background-color: #2c2c2c;
  color: #e3c9a8;
  font-family: ui-monospace, 'Cascadia Code', Consolas, 'Courier New', monospace;
  font-size: 0.88em;
}

.markdown-preview :deep(pre) {
  margin: 12px 0;
  padding: 14px 16px;
  border: 1px solid #2e2e2e;
  border-radius: 8px;
  background-color: #1a1a1a;
  overflow-x: auto;
  line-height: 1.65;
}

.markdown-preview :deep(pre code) {
  padding: 0;
  background-color: transparent;
  color: #d6d6d6;
  font-size: 13px;
}

.markdown-preview :deep(hr) {
  margin: 20px 0;
  border: none;
  border-top: 1px solid #3a3a3a;
}

.markdown-preview :deep(table) {
  margin: 12px 0;
  border-collapse: collapse;
  font-size: 14px;
}

.markdown-preview :deep(th),
.markdown-preview :deep(td) {
  padding: 6px 12px;
  border: 1px solid #3a3a3a;
  text-align: left;
}

.markdown-preview :deep(th) {
  background-color: #2a2a2a;
  font-weight: 600;
  color: #f0f0f0;
}

.markdown-preview :deep(tbody tr:nth-child(even)) {
  background-color: rgba(255, 255, 255, 0.02);
}

.markdown-preview :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
</style>
