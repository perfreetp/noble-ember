import { Show } from 'solid-js';
import { state } from '../state/store';

export default function Toast() {
  return (
    <div class="toast-wrap">
      <Show when={state.toast}>
        {(t) => (
          <div class={`toast ${t().kind}`}>{t().text}</div>
        )}
      </Show>
    </div>
  );
}
