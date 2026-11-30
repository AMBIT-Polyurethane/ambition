// The location spreadsheets are retired (0120): A.I. is the only inventory record. Some database messages still
// promise "the spreadsheet catches up"; drop those sentences before they reach anyone.
export const noSheet = (m: string) =>
  String(m ?? "")
    .replace(/\s*The (spreadsheet|COUNT SHEET) catches up within 2 minutes\.?/g, "")
    .replace(/\s*Its row goes onto the COUNT SHEET within 2 minutes\.?/g, "")
    .replace(/\s*\(its COUNT SHEET row is added within 2 minutes\)/g, "")
    .replace(/ \((Adj|new row) on FOAM LOTS\)/g, "")
    .replace(/ on FOAM LOTS/g, "")
    .trim();
