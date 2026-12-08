import type { ParseResult, ParsedStockRow } from '@/types/highlist';

interface ColumnMapping {
  sr: number;
  stockName: number;
  symbol: number;
  close: number;
  percentChange: number;
  value: number;
  sector: number;
  industry: number;
}

const DEFAULT_MAPPING: ColumnMapping = {
  sr: 0,
  stockName: 1,
  symbol: 2,
  close: 3,
  percentChange: 4,
  value: 5,
  sector: 6,
  industry: 7,
};

const DEFAULT_MAPPING_NO_SR: ColumnMapping = {
  sr: -1,
  stockName: 0,
  symbol: 1,
  close: 2,
  percentChange: 3,
  value: 4,
  sector: 5,
  industry: 6,
};

function normalizeHeaderToken(token: string): string {
  return token
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function splitColumns(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim());
  }
  // Fallback when tabs were converted to 2+ spaces (e.g., copied/formatted plain text)
  return line.split(/\s{2,}/).map((cell) => cell.trim());
}

function isLikelyHeader(cells: string[]): boolean {
  const joined = cells.map(normalizeHeaderToken);
  const hasSymbol = joined.some(
    (c) => c === 'symbol' || c === 'ticker' || c === 'nse symbol'
  );
  const hasStockName = joined.some(
    (c) => c === 'stock name' || c === 'name' || c === 'company'
  );
  const hasClose = joined.some(
    (c) => c === 'close' || c === 'ltp' || c === 'price'
  );
  const hasSr = joined.some((c) => c === 'sr' || c === 'sr no' || c === 's no');
  return (hasSymbol && (hasStockName || hasClose)) || (hasSr && hasStockName);
}

function resolveMappingFromHeader(cells: string[]): ColumnMapping {
  const normalized = cells.map(normalizeHeaderToken);
  const findIdx = (candidates: string[]): number =>
    normalized.findIndex((c) => candidates.includes(c));

  const sr = findIdx(['sr', 'sr no', 's no', 'serial', '#']);
  const stockName = findIdx(['stock name', 'name', 'company', 'stock']);
  const symbol = findIdx(['symbol', 'ticker', 'nse symbol', 'scrip']);
  const close = findIdx(['close', 'ltp', 'price', 'cmp']);
  const percentChange = findIdx([
    '% change',
    '%_change',
    'percent change',
    'pct change',
    '% chg',
    'change %',
    'chg %',
  ]);
  const value = findIdx(['value', 'val', 'turnover', 'volume']);
  const sector = findIdx(['sector']);
  const industry = findIdx(['industry', 'sub sector', 'subsector']);

  // Fallback to positional indices if some expected headers had unusual wording
  return {
    sr: sr !== -1 ? sr : 0,
    stockName: stockName !== -1 ? stockName : 1,
    symbol: symbol !== -1 ? symbol : 2,
    close: close !== -1 ? close : 3,
    percentChange: percentChange !== -1 ? percentChange : 4,
    value: value !== -1 ? value : 5,
    sector: sector !== -1 ? sector : 6,
    industry: industry !== -1 ? industry : 7,
  };
}

/**
 * Parses numeric values with optional thousands commas and optional trailing %.
 * Returns null if the raw string is empty; returns NaN if non-empty and unparseable.
 */
export function parseNumericValue(
  raw: string,
  options: { allowPercent?: boolean } = {}
): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') {
    return null;
  }

  let cleaned = trimmed.replace(/,/g, '').replace(/\s+/g, '');
  if (options.allowPercent) {
    cleaned = cleaned.replace(/%$/g, '');
  }

  // Strict finite number check (rejects "12abc", "NaN", "Infinity", etc.)
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return Number.NaN;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function getCell(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) return '';
  return cells[index]?.trim() ?? '';
}

function isValidSymbol(symbol: string): boolean {
  // NSE/Chartink symbols can include letters, digits, &, -, .
  return /^[A-Z0-9][A-Z0-9&.-]{0,29}$/.test(symbol);
}

/**
 * Parses pasted Chartink table text into structured rows with explicit validation.
 * Never silently drops malformed rows.
 */
export function parseChartinkTable(rawInput: string): ParseResult {
  const lines = rawInput.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const nonEmptyLines: Array<{ lineNumber: number; text: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length > 0) {
      nonEmptyLines.push({ lineNumber: i + 1, text: lines[i] });
    }
  }

  if (nonEmptyLines.length === 0) {
    return {
      rows: [],
      validRows: [],
      duplicateRows: [],
      invalidRows: [],
      totalNonEmptyRows: 0,
      hasHeader: false,
      headerColumns: [],
      canImport: false,
      blockingErrors: ['Paste table rows from Chartink before previewing or importing.'],
    };
  }

  let hasHeader = false;
  let headerColumns: string[] = [];
  let mapping: ColumnMapping | null = null;
  let dataStartIndex = 0;

  const firstRowCells = splitColumns(nonEmptyLines[0].text.trim());
  if (isLikelyHeader(firstRowCells)) {
    hasHeader = true;
    headerColumns = firstRowCells;
    mapping = resolveMappingFromHeader(firstRowCells);
    dataStartIndex = 1;
  }

  const rows: ParsedStockRow[] = [];
  const validRows: ParsedStockRow[] = [];
  const duplicateRows: ParsedStockRow[] = [];
  const invalidRows: ParsedStockRow[] = [];
  const seenSymbols = new Set<string>();

  for (let i = dataStartIndex; i < nonEmptyLines.length; i++) {
    const { lineNumber, text } = nonEmptyLines[i];
    const cells = splitColumns(text.trim());

    // Trim trailing empty cells caused by trailing tabs / empty "Add Column"
    while (cells.length > 0 && cells[cells.length - 1] === '') {
      cells.pop();
    }

    // Determine row-level mapping if no header was supplied
    let rowMapping = mapping;
    if (!rowMapping) {
      const col0 = cells[0] ?? '';
      const looksLikeSr = /^\d+$/.test(col0);
      rowMapping = looksLikeSr ? DEFAULT_MAPPING : DEFAULT_MAPPING_NO_SR;
    }

    const sr = rowMapping.sr >= 0 ? getCell(cells, rowMapping.sr) : '';
    const stockName = getCell(cells, rowMapping.stockName);
    const rawSymbol = getCell(cells, rowMapping.symbol);
    const symbol = rawSymbol.trim().toUpperCase();
    const rawClose = getCell(cells, rowMapping.close);
    const rawPercentChange = getCell(cells, rowMapping.percentChange);
    const rawValue = getCell(cells, rowMapping.value);
    const sector = getCell(cells, rowMapping.sector);
    const industry = getCell(cells, rowMapping.industry);

    const errors: string[] = [];

    if (cells.length < 3) {
      errors.push(
        `Too few columns (${cells.length} found). Expected tab-separated or multi-space Chartink row.`
      );
    }

    if (!symbol) {
      errors.push('Missing stock symbol.');
    } else if (!isValidSymbol(symbol)) {
      errors.push(`Invalid stock symbol "${rawSymbol}".`);
    }

    if (!stockName) {
      errors.push('Missing stock name.');
    }

    const parsedClose = parseNumericValue(rawClose);
    if (parsedClose === null) {
      errors.push('Missing close price.');
    } else if (Number.isNaN(parsedClose)) {
      errors.push(`Invalid close price "${rawClose}".`);
    } else if (parsedClose < 0) {
      errors.push(`Close price cannot be negative ("${rawClose}").`);
    }

    const parsedPercentChange = parseNumericValue(rawPercentChange, {
      allowPercent: true,
    });
    if (parsedPercentChange === null) {
      errors.push('Missing % change.');
    } else if (Number.isNaN(parsedPercentChange)) {
      errors.push(`Invalid % change "${rawPercentChange}".`);
    }

    const parsedValue = parseNumericValue(rawValue);
    if (parsedValue !== null && Number.isNaN(parsedValue)) {
      errors.push(`Invalid Value "${rawValue}".`);
    }

    let status: ParsedStockRow['status'] = 'valid';
    if (errors.length > 0) {
      status = 'invalid';
    } else if (seenSymbols.has(symbol)) {
      status = 'duplicate';
    } else {
      seenSymbols.add(symbol);
    }

    const parsedRow: ParsedStockRow = {
      rowNumber: lineNumber,
      sr,
      stockName,
      symbol,
      close:
        parsedClose !== null && !Number.isNaN(parsedClose) ? parsedClose : null,
      percentChange:
        parsedPercentChange !== null && !Number.isNaN(parsedPercentChange)
          ? parsedPercentChange
          : null,
      value:
        parsedValue !== null && !Number.isNaN(parsedValue) ? parsedValue : null,
      sector,
      industry,
      rawClose,
      rawPercentChange,
      rawValue,
      status,
      errors,
      rawLine: text,
    };

    rows.push(parsedRow);
    if (status === 'valid') validRows.push(parsedRow);
    else if (status === 'duplicate') duplicateRows.push(parsedRow);
    else invalidRows.push(parsedRow);
  }

  const blockingErrors: string[] = [];
  if (validRows.length === 0) {
    blockingErrors.push('No valid stock rows found in the pasted input.');
  }
  if (invalidRows.length > 0) {
    blockingErrors.push(
      `${invalidRows.length} malformed row${invalidRows.length === 1 ? '' : 's'} detected. Fix or remove highlighted rows before importing.`
    );
  }

  return {
    rows,
    validRows,
    duplicateRows,
    invalidRows,
    totalNonEmptyRows: rows.length,
    hasHeader,
    headerColumns,
    canImport: validRows.length > 0 && invalidRows.length === 0,
    blockingErrors,
  };
}
