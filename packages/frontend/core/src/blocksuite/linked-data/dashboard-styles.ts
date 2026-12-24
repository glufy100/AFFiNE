import { css } from 'lit';

export const dashboardStyles = css`
  .dash-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 10px;
  }
  .dash-grid article {
    min-width: 0;
    position: relative;
    padding: 14px;
    border: 1px solid var(--affine-border-color);
    border-radius: 9px;
    overflow-wrap: anywhere;
  }
  .dash-grid article > strong {
    display: block;
    color: var(--affine-text-secondary-color);
    padding-right: 29px;
    font-size: 13px;
    font-weight: 500;
    min-height: 21px;
  }
  .dash-grid output {
    display: block;
    font-size: clamp(24px, 6cqw, 38px);
    font-weight: 600;
    letter-spacing: -0.03em;
    color: var(--dash-color);
    margin-top: 7px;
  }
  .dash-grid :is(b, output) {
    font-variant-numeric: tabular-nums;
  }
  .dash-grid .dash-wide {
    grid-column: 1/-1;
  }
  .dash-settings summary {
    position: absolute;
    top: 7px;
    right: 6px;
    list-style: none;
    padding: 6px;
    letter-spacing: 1px;
    cursor: pointer;
    border-radius: 6px;
    color: var(--affine-text-secondary-color);
  }
  .dash-settings summary::-webkit-details-marker {
    display: none;
  }
  .dash-settings summary:hover,
  .dash-settings[open] summary {
    background: var(--affine-hover-color);
  }
  .dash-settings > div {
    border-block: 1px solid var(--affine-border-color);
    padding: 6px 0;
    margin-top: 8px;
  }
  .ld-panel article .dash-settings label {
    justify-content: space-between;
    font-size: 12px;
    margin: 4px 0;
    flex-wrap: wrap;
  }
  .dash-settings label :is(input:not([type='checkbox']), select) {
    flex: 1 1 98px;
    max-width: 65%;
    border-color: var(--affine-border-color);
  }
  .dash-settings .ld-tools {
    padding-inline: 0;
  }
  .dash-grid svg {
    display: block;
    margin: auto;
    width: 100%;
    max-height: 200px;
  }
  .dash-axis {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
  }
  .dash-values {
    font-size: 12px;
    margin-top: 8px;
  }
  .dash-values summary {
    cursor: pointer;
  }
  .dash-bars,
  .dash-values {
    overflow: auto;
    max-height: 290px;
  }
  .dash-bars {
    margin-top: 10px;
  }
  .dash-bars > div {
    display: grid;
    grid-template-columns: minmax(30px, 26%) 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
    font-size: 13px;
  }
  .dash-bars span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dash-track {
    position: relative;
    height: 12px;
    border-radius: 3px;
    background: var(--affine-background-secondary-color);
  }
  .dash-track i {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--dash-color);
    border-radius: 3px;
  }
  .dash-donut {
    display: flex;
    gap: 18px;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    margin: 15px 0;
    font-size: 13px;
  }
  .dash-circle {
    width: min(136px, 100%);
    aspect-ratio: 1;
    border-radius: 50%;
    mask: radial-gradient(circle, transparent 44%, black 45%);
  }
  .dash-donut i {
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 6px;
    border-radius: 3px;
  }
  @container (max-width:430px) {
    .dash-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media print {
    .dash-settings {
      display: none;
    }
    .dash-bars {
      max-height: none;
      overflow: visible;
    }
  }
`;
