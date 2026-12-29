// Use the browser workbook implementation in both the client and Next.js SSR graph.
declare module "exceljs/dist/exceljs.min.js" {
  import * as ExcelJS from "exceljs";
  export default ExcelJS;
}
