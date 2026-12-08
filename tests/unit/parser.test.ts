import { describe, expect, it } from 'vitest';
import {
  PROMPT_EXACT_SAMPLE,
  SAMPLE_25_ROW_CHARTINK_TSV,
} from '@/lib/fixtures/sampleData';
import { parseChartinkTable, parseNumericValue } from '@/lib/parser/chartinkParser';

describe('parseNumericValue', () => {
  it('normalizes comma-separated prices, percentages, and negative values', () => {
    expect(parseNumericValue('1,073.8')).toBe(1073.8);
    expect(parseNumericValue('11,410')).toBe(11410);
    expect(parseNumericValue('2.59%', { allowPercent: true })).toBe(2.59);
    expect(parseNumericValue('-2.26%', { allowPercent: true })).toBe(-2.26);
    expect(parseNumericValue('845.56')).toBe(845.56);
    expect(parseNumericValue('')).toBeNull();
    expect(parseNumericValue('abc')).toBeNaN();
  });
});

describe('parseChartinkTable', () => {
  it('parses the exact sample rows supplied in the prompt', () => {
    const result = parseChartinkTable(PROMPT_EXACT_SAMPLE);

    expect(result.hasHeader).toBe(true);
    expect(result.canImport).toBe(true);
    expect(result.validRows).toHaveLength(2);
    expect(result.duplicateRows).toHaveLength(0);
    expect(result.invalidRows).toHaveLength(0);

    expect(result.validRows[0]).toMatchObject({
      symbol: 'BBOX',
      stockName: 'Black Box Ltd',
      close: 1073.8,
      percentChange: 2.59,
      value: 845.56,
      sector: 'i.t',
      industry: 'computers - software - medium / small',
      status: 'valid',
    });

    expect(result.validRows[1]).toMatchObject({
      symbol: 'ATHERENERG',
      stockName: 'Ather Energy Ltd',
      close: 2032.9,
      percentChange: 4.97,
      value: 591.05,
      sector: 'auto',
      industry: 'automobiles - scooters and 3 - wheeler',
      status: 'valid',
    });
  });

  it('parses a full 25-row Chartink table with empty Add Column, commas, and negative percentages', () => {
    const result = parseChartinkTable(SAMPLE_25_ROW_CHARTINK_TSV);

    expect(result.hasHeader).toBe(true);
    expect(result.totalNonEmptyRows).toBe(25);
    expect(result.validRows).toHaveLength(25);
    expect(result.duplicateRows).toHaveLength(0);
    expect(result.invalidRows).toHaveLength(0);
    expect(result.canImport).toBe(true);

    const dixon = result.validRows.find((r) => r.symbol === 'DIXON');
    expect(dixon?.close).toBe(11410);

    const mazdock = result.validRows.find((r) => r.symbol === 'MAZDOCK');
    expect(mazdock?.percentChange).toBe(-2.26);
  });

  it('handles multi-space column spacing, blank rows, and leading/trailing whitespace', () => {
    const spacedInput = [
      '',
      '  Sr.    Stock Name    Symbol    close    %_change    Value    sector    industry  ',
      '',
      '  1    Black Box Ltd    bbox    1,073.8    2.59%    845.56    i.t    computers - software - medium / small  ',
      '',
      '  2    Ather Energy Ltd    atherenerg    2,032.9    4.97%    591.05    auto    automobiles - scooters and 3 - wheeler  ',
      '',
    ].join('\n');

    const result = parseChartinkTable(spacedInput);
    expect(result.hasHeader).toBe(true);
    expect(result.validRows).toHaveLength(2);
    expect(result.validRows[0].symbol).toBe('BBOX');
    expect(result.validRows[1].symbol).toBe('ATHERENERG');
    expect(result.canImport).toBe(true);
  });

  it('detects duplicate symbols without discarding them silently', () => {
    const dupInput = [
      'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry',
      '1\tBlack Box Ltd\tBBOX\t1,073.8\t2.59%\t845.56\ti.t\tsoftware',
      '2\tBlack Box Ltd\tbbox\t1,075.0\t2.70%\t850.00\ti.t\tsoftware',
      '3\tAther Energy Ltd\tATHERENERG\t2,032.9\t4.97%\t591.05\tauto\tscooters',
    ].join('\n');

    const result = parseChartinkTable(dupInput);
    expect(result.validRows).toHaveLength(2);
    expect(result.duplicateRows).toHaveLength(1);
    expect(result.duplicateRows[0].symbol).toBe('BBOX');
    expect(result.duplicateRows[0].status).toBe('duplicate');
    expect(result.canImport).toBe(true);
  });

  it('flags missing symbols and invalid numbers with explicit error messages', () => {
    const badInput = [
      'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry',
      '1\tBlack Box Ltd\t\t1,073.8\t2.59%\t845.56\ti.t\tsoftware',
      '2\tAther Energy Ltd\tATHERENERG\tNOT_A_NUM\t4.97%\t591.05\tauto\tscooters',
      '3\tTrent Ltd\tTRENT\t6,842.3\tBAD%\t\tretail\tstores',
    ].join('\n');

    const result = parseChartinkTable(badInput);
    expect(result.validRows).toHaveLength(0);
    expect(result.invalidRows).toHaveLength(3);
    expect(result.canImport).toBe(false);
    expect(result.invalidRows[0].errors).toContain('Missing stock symbol.');
    expect(result.invalidRows[1].errors[0]).toContain('Invalid close price');
    expect(result.invalidRows[2].errors[0]).toContain('Invalid % change');
  });

  it('recognizes reordered columns from header names and handles optional empty Value', () => {
    const reordered = [
      'Symbol\tStock Name\tclose\t%_change\tValue\tsector\tindustry\tExtraCol',
      'BBOX\tBlack Box Ltd\t1,073.8\t2.59%\t\ti.t\tsoftware\tignored',
    ].join('\n');

    const result = parseChartinkTable(reordered);
    expect(result.hasHeader).toBe(true);
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0]).toMatchObject({
      symbol: 'BBOX',
      stockName: 'Black Box Ltd',
      close: 1073.8,
      percentChange: 2.59,
      value: null,
      sector: 'i.t',
    });
  });
});
