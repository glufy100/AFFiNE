# Editor V3 · Dashboards

Both [Editor V3](https://github.com/glufy100/AFFiNE/tree/feat/editor-v3) and [the combined edition](https://github.com/glufy100/AFFiNE/tree/feat/spreadsheet-editor-v3) include [columns and sections](editor-v1.md) and [linked data](editor-v2.md). The combined edition also reads calculated spreadsheet cells.

## Build a spending dashboard

1. Create a simple table in a note named **Budget**. Enter **Category** and **Amount** in the first row. Enter **Food** and **12**, **Transport** and **8**, then **Food** and **5** in the next three rows.
2. In another note, type `/dashboard`, choose **Dashboard**, select **Budget** and choose the simple table. In the combined edition you can enter the same values in A1 through B4 of a spreadsheet and choose **Document spreadsheet** instead.
3. You should see three rows and a total of 25. The chart groups Food (17) and Transport (8). Change 12 to 15 in the source. When you return to the dashboard, the total is 28.
4. Type **Food** in **Filter rows** to see two rows worth 20. Clear the filter to restore the full view.

For a database, open its **…** menu and choose **Add dashboard**. You can also use the page picker from another note. Use a separate dashboard block for each source.

## Customize the view

- Select **Add indicator** for one number or **Add chart** for a breakdown.
- Open **Configure widget** to choose a title, display, calculation, value column, grouping and color. Count rows or unique values, or calculate a sum, average, minimum or maximum. Numeric calculations skip blank cells, nonnumeric text and errors.
- Choose bars, a line or a donut. Donuts need a positive total and no negative values. Bars and lines display up to 50 groups. Use **Show values** on a line or donut for the amounts.
- Use **Full width** and the move controls to arrange widgets. Removing a widget leaves the source intact.

Settings are saved with the note. Readers also need permission to open the source. Filters change the view for everyone reading the dashboard. Use a V3 or newer compatible client on each device. In [Releases](https://github.com/glufy100/AFFiNE/releases), look for `editor-v3-` or `spreadsheet-editor-v3-` after a successful build.
