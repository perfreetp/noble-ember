<script>
  import Toolbar from './components/Toolbar.svelte';
  import CanvasStage from './components/CanvasStage.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import StatusBar from './components/StatusBar.svelte';
  import { ui } from './lib/store.js';
</script>

<div class="app">
  <Toolbar />
  <div class="main">
    <CanvasStage />
    <Sidebar />
  </div>
  <StatusBar />
  {#if $ui.toast}
    <div class="toast" role="status">{$ui.toast}</div>
  {/if}
</div>
