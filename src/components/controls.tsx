import type { Component, JSX } from 'solid-js';
import { For } from 'solid-js';

export function Section(props: { title: string; icon?: string; children: JSX.Element; accent?: string }) {
  return (
    <section class="panel-section">
      <header class="panel-section-h">
        <span class="panel-section-dot" style={{ background: props.accent ?? 'var(--brand)' }} />
        <h3>{props.title}</h3>
      </header>
      <div class="panel-section-b">{props.children}</div>
    </section>
  );
}

export function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <label class="row-slider">
      <span class="row-slider-label">
        {props.label}
        <em>{props.format ? props.format(props.value) : `${props.value}${props.unit ?? ''}`}</em>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onInput={(e) => props.onChange(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  );
}

export function NumberField(props: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label class="num-field">
      <span>{props.label}</span>
      <div class="num-input-wrap">
        <input
          type="number"
          value={Math.round(props.value * 10) / 10}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          onChange={(e) => {
            const v = Number((e.target as HTMLInputElement).value);
            if (!Number.isNaN(v)) props.onChange(v);
          }}
        />
        {props.unit ? <i>{props.unit}</i> : null}
      </div>
    </label>
  );
}

export function Segmented<T extends string>(props: {
  options: Array<{ value: T; label: string; title?: string }>;
  value: T;
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div class={`segmented ${props.size === 'sm' ? 'segmented-sm' : ''}`}>
      <For each={props.options}>
        {(o) => (
          <button
            type="button"
            classList={{ active: props.value === o.value }}
            title={o.title}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}

export function ActionButton(props: {
  children: JSX.Element;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger' | 'soft';
  disabled?: boolean;
  title?: string;
  class?: string;
}) {
  return (
    <button
      type="button"
      title={props.title}
      disabled={props.disabled}
      class={`btn btn-${props.variant ?? 'ghost'} ${props.class ?? ''}`}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button
      type="button"
      class="toggle-row"
      onClick={() => props.onChange(!props.checked)}
      title={props.hint}
    >
      <span class={`switch ${props.checked ? 'on' : ''}`}>
        <span class="switch-knob" />
      </span>
      <span class="toggle-label">{props.label}</span>
    </button>
  );
}

export const Icon: Component<{ name: string; size?: number }> = (props) => {
  const s = props.size ?? 16;
  const paths: Record<string, string> = {
    select: 'M5 3l14 9-6 1.5L10 19l-5-16z',
    window: 'M4 5h16v14H4z M4 9h16 M9 5v14',
    fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
    plus: 'M12 5v14 M5 12h14',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
    upload: 'M12 16V4 M7 9l5-5 5 5 M4 20h16',
    download: 'M12 4v12 M7 11l5 5 5-5 M4 20h16',
    palette: 'M12 3a9 9 0 100 18c1.5 0 2-1 2-2 0-1.5 1-2 2.5-2H18a3 3 0 003-3c0-6-4-9-9-9z M7.5 11a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4z M12 7.5a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4z M16.5 10a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4z',
    link: 'M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1.5 1.5 M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1.5-1.5',
    alert: 'M12 3L2 20h20L12 3z M12 10v5 M12 18v.5',
    layers: 'M12 3l9 5-9 5-9-5 9-5z M3 13l9 5 9-5 M3 17l9 5 9-5',
    box: 'M3 7l9-4 9 4v10l-9 4-9-4V7z M3 7l9 4 9-4 M12 11v10',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 9a3 3 0 100 6 3 3 0 000-6z',
    ruler: 'M3 17L17 3l4 4L7 21l-4-4z M7 13l2 2 M10 10l2 2 M13 7l2 2',
    image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9a1.5 1.5 0 100-3 1.5 1.5 0 000 3z',
    file: 'M6 2h8l4 4v16H6z M14 2v4h4',
    close: 'M6 6l12 12 M18 6L6 18',
    check: 'M4 12l5 5L20 6',
    arrowUp: 'M12 19V5 M6 11l6-6 6 6',
    arrowDown: 'M12 5v14 M6 13l6 6 6-6',
    arrowLeft: 'M19 12H5 M11 6l-6 6 6 6',
    arrowRight: 'M5 12h14 M13 6l6 6-6 6',
    spark: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5L18 18 M18 6l-2.5 2.5 M8.5 15.5L6 18',
  };
  const d = paths[props.name] ?? paths.box;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
};
