<template>
  <!--
    通用虚拟列表: 只渲染可视区 + overscan 的行, 支撑几百上千行不卡。
    每行高度固定(由 itemHeight 决定), 与骨架屏同高, 加载切换不跳动。
  -->
  <div ref="scrollerRef" class="vl-scroller" @scroll.passive="onScroll">
    <div class="vl-spacer" :style="{ height: totalHeight + 'px', position: 'relative' }">
      <div
        v-for="item in visibleItems"
        :key="item[keyField]"
        class="vl-row"
        :style="{ transform: `translateY(${item.__top}px)`, height: itemHeight + 'px' }"
      >
        <slot :item="item" :index="item.__index" />
      </div>
    </div>
    <div v-if="!items.length && !loading" class="empty">{{ emptyText }}</div>
    <slot name="bottom" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  items: { type: Array, required: true },
  itemHeight: { type: Number, default: 64 },
  keyField: { type: String, default: 'id' },
  overscan: { type: Number, default: 6 },
  loading: { type: Boolean, default: false },
  emptyText: { type: String, default: '暂无数据' },
});

const scrollerRef = ref(null);
const scrollTop = ref(0);
const viewportHeight = ref(400);
let ro = null;

const totalHeight = computed(() => props.items.length * props.itemHeight);

const visibleItems = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / props.itemHeight) - props.overscan);
  const visibleCount = Math.ceil(viewportHeight.value / props.itemHeight) + props.overscan * 2;
  const end = Math.min(props.items.length, start + visibleCount);
  const out = [];
  for (let i = start; i < end; i++) {
    out.push({ ...props.items[i], __top: i * props.itemHeight, __index: i });
  }
  return out;
});

function onScroll(e) {
  scrollTop.value = e.target.scrollTop;
}

onMounted(() => {
  viewportHeight.value = scrollerRef.value.clientHeight || 400;
  ro = new ResizeObserver((entries) => {
    viewportHeight.value = entries[0].contentRect.height;
  });
  ro.observe(scrollerRef.value);
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<style scoped>
.vl-scroller {
  position: relative; height: 100%; overflow-y: auto; overflow-x: hidden;
}
.vl-row {
  position: absolute; left: 0; right: 0;
  will-change: transform;
}
</style>
