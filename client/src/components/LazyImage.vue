<template>
  <!--
    视口懒加载图片: 进入视口才真正设置 src;
    加载前/中显示同尺寸骨架, 图片解码完成后淡入, 全程不跳动。
  -->
  <div ref="root" class="lazy-img" :style="{ width, height, borderRadius }">
    <div v-if="!loaded" class="skeleton lazy-placeholder" :style="{ width: '100%', height: '100%' }" />
    <img
      :src="inView ? src : ''"
      :alt="alt"
      class="lazy-el"
      :class="{ 'is-loaded': loaded }"
      @load="onLoad"
      @error="errored = true"
    />
    <div v-if="errored" class="lazy-error">图片加载失败</div>
    <slot />
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';

const props = defineProps({
  src: { type: String, required: true },
  alt: { type: String, default: '' },
  width: { type: String, default: '100%' },
  height: { type: String, default: '180px' },
  borderRadius: { type: String, default: '8px' },
  rootMargin: { type: String, default: '60px' },
});

const root = ref(null);
const inView = ref(false);
const loaded = ref(false);
const errored = ref(false);
let io = null;

function onLoad() {
  // 仅在真实 src 加载完成后翻态, 避免空 src 误触发
  if (inView.value) loaded.value = true;
}

onMounted(() => {
  // 以最近的可滚动祖先作为观察根, 语义与内部滚动容器(而非浏览器视口)一致
  let scrollRoot = null;
  let node = root.value.parentElement;
  while (node) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) {
      scrollRoot = node;
      break;
    }
    node = node.parentElement;
  }
  io = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      inView.value = true;
      io.disconnect();
    }
  }, { root: scrollRoot, rootMargin: props.rootMargin });
  io.observe(root.value);
});
onBeforeUnmount(() => io?.disconnect());

watch(() => props.src, () => {
  loaded.value = false;
  errored.value = false;
});
</script>

<style scoped>
.lazy-img { position: relative; overflow: hidden; background: #eef2f7; flex: none; }
.lazy-el {
  width: 100%; height: 100%; object-fit: cover; display: block;
  opacity: 0;
}
.lazy-el.is-loaded { opacity: 1; animation: lazy-fade .25s ease-out; }
.lazy-placeholder { position: absolute; inset: 0; z-index: 1; }
.lazy-error {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  color: var(--muted); font-size: 12px;
}
@keyframes lazy-fade { from { opacity: 0; } to { opacity: 1; } }
</style>
