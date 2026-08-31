import { strToU8, zipSync } from 'fflate';

export type WorkbookCell = string | number | null;
export type WorkbookSheet = { name: string; rows: WorkbookCell[][] };

const MAX_ROWS = 10_000;
const MAX_XML_BYTES = 12 * 1024 * 1024;

function xmlText(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function columnName(index: number) {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    value -= 1;
    result = String.fromCharCode(65 + value % 26) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function cellXml(value: WorkbookCell, row: number, column: number) {
  const reference = `${columnName(column)}${row}`;
  if (value == null) return `<c r="${reference}"/>`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${reference}"><v>${value}</v></c>`;
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlText(String(value))}</t></is></c>`;
}

function sheetXml(rows: WorkbookCell[][]) {
  if (rows.length > MAX_ROWS + 1) throw new Error('XLSX_ROW_LIMIT');
  const rowXml = rows.map((cells, rowIndex) => `<row r="${rowIndex + 1}">${cells
    .map((value, columnIndex) => cellXml(value, rowIndex + 1, columnIndex)).join('')}</row>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  if (strToU8(xml).byteLength > MAX_XML_BYTES) throw new Error('XLSX_SIZE_LIMIT');
  return xml;
}

export function buildXlsx(sheets: WorkbookSheet[]) {
  if (sheets.length === 0 || sheets.length > 8) throw new Error('XLSX_SHEET_LIMIT');
  const safeNames = sheets.map((sheet, index) => xmlText(sheet.name.replace(/[\\/?*\[\]:]/g, '').slice(0, 31)
    || `Sheet${index + 1}`));
  const workbookSheets = safeNames.map((name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const relationships = sheets.map((_sheet, index) => `<Relationship Id="rId${index + 1}" `+
    `Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" `+
    `Target="worksheets/sheet${index + 1}.xml"/>`).join('');
  const overrides = sheets.map((_sheet, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" `+
    `ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`+
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`+
      `<Default Extension="xml" ContentType="application/xml"/>`+
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`+
      `${overrides}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`+
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`+
      `</Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" `+
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`),
  };
  sheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(sheetXml(sheet.rows)); });
  return zipSync(files, { level: 6 });
}

export function safeExportFilename(organizationName: string, month: string) {
  const organization = organizationName.normalize('NFKC').replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 40) || '조직';
  return `FMS_근무현황_${organization}_${month}.xlsx`;
}
