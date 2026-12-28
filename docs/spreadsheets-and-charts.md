# Spreadsheets and charts

A document has one spreadsheet. Use **Page** to write a report, **Spreadsheet** to edit the underlying cells and **Edgeless** to lay out the sheet and charts on a canvas. Switch views in the document header on desktop or in the **…** menu on mobile.

## Try a live chart

In a fresh local demo workspace, open **First Folder → Explore charts**. On mobile, open a document and choose **… → Explore charts**. In the example, switch to **Spreadsheet**, change B3 from 18 to 24 and press Enter. Return to Page. The existing chart now shows **24** for February. Reopen the document to check the saved value.

## Create a spreadsheet

Open **All docs**, click the arrow beside **New doc** and choose **New spreadsheet**. For an existing document, choose **Spreadsheet** in its header. Choose **… → Default to Spreadsheet mode** to open that document in the sheet next time. On Mac, **New spreadsheet** is also available in the AFFiNE menu bar icon. Switching views temporarily does not change the saved document default; reopening will restore the default.

The spreadsheet actions appear just after **…** in the document header. On narrow windows, hover over the icons for their labels. Use **Insert chart** to create a chart. Open **… → Library** to place an existing chart or import a JSON file. **Merge cells** appears when you select a range. Presentation remains available in the other document modes.

| Task           | Steps                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move around    | Enter an address such as `B12` in **Go to cell** and press Enter. Use arrows to scroll across the sheet. Tab and Shift+Tab leave the grid at the last and first visible columns.            |
| Edit a cell    | Double-click it, press F2 or use **Value or formula**. Press Enter to commit the edit or Escape to cancel an in-cell edit.                                                                  |
| Use a formula  | Start with `=`. Type `=SU`, select a suggestion with the arrow keys and press Tab to complete its name. Try `=SUM(B2:B4)` or `=IF(B3>15;"High";"Low")`.                                     |
| Add a checkbox | Select a blank cell or one containing 0 or 1. Choose **Checkbox**. Click the box to toggle it. Choose **Remove checkbox** to restore the previous value, or press Delete to clear the cell. |
| Format cells   | Click a cell to open its floating toolbar. Choose text style, alignment, text color or fill. Press Escape to dismiss the toolbar.                                                           |

You can also select a rectangle of empty cells and choose **Checkbox** once. Select the same range and choose **Remove checkbox** to remove the controls together. A cell that was empty before stays empty when you remove its checkbox.

To adjust a column, drag the right edge of its letter. To adjust a row, drag the bottom edge of its number. Double-click an edge to reset its size.

To merge a rectangle, drag across the cells, Shift-click the opposite corner, or type a range such as `A1:C2` in the address field and press Enter. Choose **Merge cells**. The top-left cell is displayed. The other values and formulas are preserved and still participate in calculations and exports. Select the merged cell and choose **Unmerge cells** to show them again.

Use a semicolon (`;`) between formula arguments, in either French or English. A comma directly between digits is a decimal separator: `=SUM(2,3)` is the number 2.3, while `=SUM(2;3)` sums two numbers to 5. `=SUM(2,5;3)` adds 2.5 and 3 to obtain 5.5. This convention is independent of the interface language so saved formulas keep the same meaning on every device.

For a status column of checkboxes in D2 through D4, `=COUNTIF(D2:D4;TRUE)` counts the checked rows. Use `=SUMIF(D2:D4;TRUE;B2:B4)` to total the corresponding values in column B.

## Add a chart to a report

Enter this example in A1 through C4 or select a cell, press **Cmd+Shift+V** on Mac or **Ctrl+Shift+V** elsewhere, paste the rows and choose **Import at A1** in an empty sheet.

```csv
Month,Online,In person
Jan,42,29
Feb,48,32
Mar,61,38
```

1. Choose **Insert chart** in Spreadsheet.
2. Open **Settings → Data**. Use `A2:A4` for the shared X range and `B2:B4` for the first Y range. Name the series **Online**.
3. Choose **Add series**. Name it **In person** and set its Y range to `C2:C4`.
4. Under **Style**, choose **Column**. Save and click **Insert into page** on the chart.
5. Go back to Spreadsheet and replace B3 with `=SUM(48;28)`. In Page, February now shows **76** online and **32** in person.

The **Data** tab on a linked chart also lets you edit the source cells. Avoid replacing a calculated value there if you want to keep its formula. For a single value in a report, select **Link a spreadsheet cell** in a Page table, enter `B3` and choose **Link**. Click the linked value to return to its cell.

### Choose the source

You can also start from a blank line in Page by typing `/chart`. The current source appears on the chart. Open **Settings → Data** to configure it.

- **Chart’s own data** stores rows in the chart block. Enter a label and a value, use **Add row** as needed and save. These rows are independent of the sheet.
- **Linked to spreadsheet** reads ranges from this document. For data arranged horizontally, use `B1:D1` for X and `B2:D2` and `B3:D3` for Y. Each X and Y pair must have the same number of cells. Extend the ranges when adding data beyond their ends.
- **Chart from a table** reads an existing table or database in the document. Choose the source, category and value columns. For free-form notes, first put the labels and numbers in two columns of a table.

Save before changing sources. Switching back to a previously saved source restores its data. For **Scatter (XY)**, choose the chart type under **Style** and return to **Data**. Enter a numeric X range for each series or leave that field blank to use the shared X range.

Use **Data** to filter, sort or group rows. Use **Style** to adjust the chart type, axes, colors, labels and legend. Available controls depend on the chart type. Find saved spreadsheet charts in **Library**.

### Use the keyboard

Press **Cmd+Z** on Mac or **Ctrl+Z** on Windows and Linux to undo the last spreadsheet edit. Add **Shift** to redo it. While typing in a cell or the formula bar, the shortcut edits the draft. After Enter it undoes the committed edit. Edits made through the local MCP have a separate undo history.

- In **Settings**, focus the **Data** or **Style** tab and use the left and right arrows to switch between them. The editor keeps your draft in both tabs. Choose **Save** to apply it or press Escape to cancel.
- On a chart, use Tab to reach a legend entry. Press Enter or Space to hide or show that series. Focus stays on the entry so you can toggle it again. Activate a data point to inspect its source rows when available.
- On the Edgeless canvas, focus the spreadsheet’s move or resize handle and press an arrow key. The grid moves or changes size by 12 canvas units per press.

### Move, resize or remove a chart

In Spreadsheet, open the chart menu and choose **Place on canvas**. In Edgeless, drag the spreadsheet icon from the header onto the canvas to add the grid. Drag the grip to move it or the bottom-right handle to resize it. Double-click a cell to edit it in place. The chart has its own resize handles.

In Page, click the plot once to select its block. Press Backspace or Delete to remove it. The spreadsheet keeps its source cells. Undo restores the block.

## Import, export and restore

- **Import a file.** In Spreadsheet, choose **… → Import CSV**. Use a UTF-8 file up to 10 MiB. Each import or paste accepts up to 250,000 cells, including blanks. Commas, semicolons and tabs are supported. Press **Cmd+Shift+V** on Mac or **Ctrl+Shift+V** elsewhere with a cell selected to open **Paste data**. Both operations start at A1 and overwrite cells in the imported area. Try a new document first if you need to keep existing values.
- **Export values.** Use **… → Export → Export as CSV**. On mobile, choose **Export as CSV** directly in the document menu. CSV stores calculated values and checkbox states. A formula can display **TRUE** in English and **VRAI** in French. CSV keeps the original **VRAI** and **FAUX** values for compatibility. A leading apostrophe protects text that another spreadsheet might interpret as a formula. AFFiNE shows the original text when you import the file again. To restore checkbox controls after import, select the cells individually and choose **Checkbox**. If the file contains one cell address per line, keep the original export filename so the importer can restore the positions.
- **Save an editable copy.** On desktop, choose **… → Export → Export to Snapshot**. Restore the `.bs.zip` file through **… → Import → Snapshot**. A snapshot preserves formulas, interactive controls, formatting and live chart links.
- **Share a chart.** Choose **Export chart** and download a PNG or SVG. Use **Export as JSON** to keep a snapshot of the chart values and style. In the destination spreadsheet, choose **… → Library → Import chart from JSON**. To keep the source cells editable, transfer the full document snapshot.

For links to a sheet on another page, live database ranges and conditional formatting, see [Local MCP](local-mcp.md#connect-data-across-pages).

## Troubleshooting

If a chart looks empty, check the selected source, matching range lengths, numeric values and active filters. If editing is unavailable, check your document permissions and switch out of read-only mode.

To use the report on another device, enable sync for the workspace and open the same document under the same account on the same server. A local-only workspace stays on its original device. Both clients need a version of AFFiNE that supports spreadsheet and chart blocks.
