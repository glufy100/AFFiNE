# Editor V1

Choose [Editor V1](https://github.com/glufy100/AFFiNE/tree/feat/editor-v1) for the page layout tools alone, [Spreadsheets and charts](https://github.com/glufy100/AFFiNE/tree/feat/spreadsheet-charts) for the spreadsheet tools alone, or [the combined edition](https://github.com/glufy100/AFFiNE/tree/feat/spreadsheet-editor-v1) for both.

## Put blocks side by side

1. In a note, place the cursor at the end of a top-level paragraph. Type `/2col` and press Enter. For more columns, try `/3col`, `/4col` or `/5col`.
2. The current block goes into the first column. Click in another column to type or use its **+** button to add a paragraph.
3. Drag the divider to adjust widths. Drag the dotted handle over another column to move the column with its contents. You can also focus a divider or handle and use the left and right arrow keys.
4. Use **Stack columns** in the first column to return the blocks to normal reading order. Make sure the order is right before stacking.

On narrow screens the columns stack automatically. Their saved widths return when there is room again.

## Make a collapsible section

- Type `/toggle`, press Enter, write a label, then press Enter again to write inside the section. The arrow beside the label hides or reveals the nested blocks.
- To fold a whole section of the page, use `/toggleh1`, `/toggleh2` or `/toggleh3`. Enter a title and continue writing below it. The next heading at the same or a higher level starts another section.
- Backspace at the start of the label removes the foldable setting and keeps the text.

## Put a live chart in a column

1. In the [document spreadsheet](spreadsheets-and-charts.md), enter category labels in column A and values in column B, with headers in row 1.
2. Return to the note and create two columns with `/2col`.
3. Click inside the second column, type `/chart` and choose **Chart from spreadsheet**. You can write your explanation in the first column.
4. Change a value in the spreadsheet and return to the note. The chart reflects the new value. Stacking the columns keeps the chart linked.

## Switching editions

Use the combined edition on all devices that need to edit both layouts and spreadsheets. Clients without the matching block types may be unable to display them. Back up your workspace before switching editions. The desktop builds share the internal app channel.

A successful full platform build produces a [release](https://github.com/glufy100/AFFiNE/releases) for that edition. Look for `editor-v1-` or `spreadsheet-editor-v1-` followed by the commit ID.
