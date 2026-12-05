<script lang="ts">
  import { toasts } from '../lib/store';
</script>

<div class="toast-host">
  {#each $toasts as t (t.id)}
    <div class={`toast ${t.kind}`}>
      <span class="t-icon">
        {#if t.kind === 'success'}✓{:else if t.kind === 'error'}✕{:else if t.kind === 'warn'}!{:else}i{/if}
      </span>
      <span>{t.text}</span>
    </div>
  {/each}
</div>
