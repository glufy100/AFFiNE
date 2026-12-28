import { css } from 'lit';
export const ganttStyles = css`
  .gt-panel {
    padding: 10px;
  }
  .gt-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
  }
  .gt-summary span {
    background: var(--affine-background-secondary-color);
    border-radius: 8px;
    padding: 6px 10px;
  }
  .gt-fields > div {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 5px;
  }
  .gt-fields label {
    display: flex;
    flex-direction: column;
  }
  .gt-fields select {
    border-color: var(--affine-border-color);
  }
  .gt-issues {
    color: var(--affine-error-color, #d94841);
  }
  .gt-chart {
    margin: 10px 0;
    border: 1px solid var(--affine-border-color);
    border-radius: 7px;
  }
  .gt-row,
  .gt-heading {
    display: grid;
    grid-template-columns: minmax(115px, 25%) minmax(220px, 1fr);
    align-items: center;
    min-height: 32px;
    gap: 8px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--affine-border-color);
  }
  .gt-heading {
    background: var(--affine-background-secondary-color);
  }
  .gt-row > span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .gt-track {
    height: 18px;
    position: relative;
    background: repeating-linear-gradient(
      to right,
      var(--affine-border-color) 0 1px,
      transparent 1px 10%
    );
  }
  .gt-bar {
    height: 18px;
    position: absolute;
    overflow: hidden;
    border-radius: 4px;
    min-width: 3px;
    background: var(--affine-primary-color, #4188e8);
    opacity: 0.85;
  }
  .gt-bar[data-critical='true'] {
    background: var(--affine-error-color, #e15249);
  }
  .gt-bar[data-milestone='true'] {
    width: 10px !important;
    rotate: 45deg;
    height: 10px;
    top: 4px;
  }
  .gt-bar i {
    display: block;
    height: 100%;
    background: rgba(0, 0, 0, 0.25);
  }
  .gt-editor {
    margin-top: 8px;
  }
  .gt-cards,
  .gt-board {
    display: flex;
    gap: 8px;
    overflow: auto;
    padding: 8px 0;
  }
  .gt-cards article,
  .gt-board article {
    border-radius: 8px;
    border: 1px solid var(--affine-border-color);
    padding: 8px;
    min-width: 165px;
  }
  .gt-card {
    border: 1px solid var(--affine-border-color);
    border-radius: 6px;
    margin-top: 8px;
    padding: 6px;
  }
  .gt-panel progress {
    accent-color: var(--affine-primary-color);
    width: 100%;
  }
`;
