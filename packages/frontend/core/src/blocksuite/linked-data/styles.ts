import { css } from 'lit';

export const styles = css`
  affine-linked-data,
  affine-action-button {
    display: block;
    position: relative;
    min-width: 0;
    margin: 10px 0;
    color: var(--affine-text-primary-color);
    font: 14px/1.5 var(--affine-font-family, system-ui);
    container-type: inline-size;
  }
  .ld-panel {
    border: 1px solid var(--affine-border-color);
    border-radius: 10px;
    background: var(--affine-background-primary-color);
    overflow: hidden;
  }
  .ld-panel :is(input, textarea, select, button) {
    box-sizing: border-box;
    color: inherit;
    font: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    max-width: 100%;
    min-width: 0;
    padding: 5px 8px;
  }
  .ld-panel :is(button, select, input[type='checkbox']) {
    cursor: pointer;
  }
  .ld-panel :is(button, select):hover,
  .ld-panel input:not(:read-only):hover {
    background: var(--affine-hover-color);
  }
  .ld-panel :is(input, textarea, select, button):focus-visible {
    outline: 2px solid var(--affine-primary-color);
    outline-offset: -2px;
  }
  .ld-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    font-size: 13px;
  }
  header.ld-tools {
    border-bottom: 1px solid var(--affine-border-color);
    background: var(--affine-background-secondary-color);
  }
  .ld-tools strong {
    margin-right: auto;
    font-weight: 600;
  }
  .ld-tools :is(span, button),
  .ld-panel p,
  .ld-panel th,
  .ld-panel label span {
    color: var(--affine-text-secondary-color);
  }
  .ld-tools input[type='search'] {
    flex: 1 1 130px;
    border-color: var(--affine-border-color);
  }
  .ld-tools [role='group']:not([hidden]) {
    display: flex;
    flex-wrap: wrap;
  }
  .ld-tools button[aria-pressed='true'] {
    color: var(--affine-primary-color);
    background: var(--affine-hover-color);
    font-weight: 600;
  }
  .ld-tools .ld-open {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-right: auto;
  }
  .ld-choices {
    max-height: 250px;
    overflow: auto;
    padding: 4px 8px;
  }
  .ld-choices button {
    display: block;
    width: 100%;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .ld-panel p,
  .ld-save-state {
    font-size: 12px;
    color: var(--affine-text-secondary-color);
  }
  .ld-save-state[data-title-save-state='error'] {
    color: var(--affine-error-color);
  }
  .ld-add {
    margin: 6px 12px;
    font-size: 13px;
  }
  .ld-scroll {
    overflow: auto;
    max-height: 440px;
  }
  .ld-panel table {
    width: 100%;
    border-spacing: 0;
    border-collapse: separate;
    font-size: 14px;
    margin: 0;
  }
  .ld-panel :is(th, td) {
    min-width: 132px;
    padding: 3px 6px;
    text-align: left;
    border-bottom: 1px solid var(--affine-border-color);
  }
  .ld-panel th {
    font-weight: 500;
    position: sticky;
    top: 0;
    background: var(--affine-background-secondary-color);
    z-index: 1;
  }
  .ld-panel
    :is(td, article, .ld-text)
    :is(input:not([type='checkbox']), textarea, select) {
    width: 100%;
  }
  .ld-native-source-field {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    align-items: flex-start;
    gap: 3px;
  }
  .ld-panel .ld-native-source-lock {
    width: 26px;
    height: 28px;
    flex: 0 0 26px;
    padding: 3px;
    display: grid;
    place-items: center;
    color: var(--affine-text-secondary-color);
  }
  .ld-native-source-lock[aria-pressed='true'] {
    color: var(--affine-primary-color);
    background: var(--affine-hover-color);
  }
  .ld-panel input[type='checkbox'] {
    accent-color: var(--affine-primary-color);
    width: 16px;
    height: 16px;
  }
  .ld-text {
    display: flex;
    align-items: flex-start;
    padding: 8px;
    gap: 4px;
  }
  .ld-text textarea {
    resize: vertical;
    min-height: 44px;
    field-sizing: content;
  }
  .ld-text[data-code='true'] {
    font-family: var(--affine-font-code-family, monospace);
  }
  .ld-gallery,
  .ld-list {
    max-height: 520px;
    overflow: auto;
    padding: 4px 10px;
  }
  .ld-tags {
    padding: 4px 8px;
    min-width: 0;
  }
  .ld-tags summary {
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .ld-tags label {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .ld-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(204px, 100%), 1fr));
    gap: 10px;
  }
  .ld-gallery article {
    padding: 8px;
    border: 1px solid var(--affine-border-color);
    border-radius: 8px;
  }
  .ld-name {
    font-weight: 600;
    min-width: 0;
  }
  .ld-list article {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--affine-border-color);
  }
  .ld-list article > * {
    flex: 1 1 140px;
  }
  .ld-panel article label {
    font-size: 13px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .ld-panel article label span {
    padding-left: 8px;
    overflow-wrap: anywhere;
  }
  @container (max-width:440px) {
    .ld-list .ld-name {
      flex-basis: 100%;
    }
    .ld-tools {
      padding: 5px;
    }
  }
  @media print {
    .ld-panel button,
    .ld-tools input,
    .ld-tools select {
      display: none;
    }
    .ld-scroll,
    .ld-list,
    .ld-gallery {
      max-height: none;
      overflow: visible;
    }
  }
`;
