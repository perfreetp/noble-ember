<template>
  <!-- 固定尺寸骨架块: 尺寸由外部样式决定, 与真实内容占位一致, 避免布局跳动 -->
  <div class="skeleton" :style="{ width: width, height: height, borderRadius: radius }" />
</template>

<script setup>
defineProps({
  width: { type: String, default: '100%' },
  height: { type: String, default: '16px' },
  radius: { type: String, default: '6px' },
});
</script>
