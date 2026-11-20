import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.mjs';

const fields = (records) => records.map((record) => record.fields);

describe('parseCsv', () => {
  it('reads header and rows, including a trailing empty field', () => {
    const records = parseCsv('name,district,phone\nAcme,Dhaka,+8801700000000\n');

    expect(fields(records)).toEqual([
      ['name', 'district', 'phone'],
      ['Acme', 'Dhaka', '+8801700000000'],
    ]);
    expect(records.map((record) => record.line)).toEqual([1, 2]);
  });

  it('keeps commas inside quoted fields', () => {
    const records = parseCsv('name,district\n"Acme, Dhanmondi",Dhaka\n');
    expect(records[1].fields).toEqual(['Acme, Dhanmondi', 'Dhaka']);
  });

  it('unescapes doubled quotes', () => {
    const records = parseCsv('name,district\n"The ""Best"" Centre",Dhaka\n');
    expect(records[1].fields).toEqual(['The "Best" Centre', 'Dhaka']);
  });

  it('keeps newlines inside a quoted field and counts physical lines', () => {
    const records = parseCsv('name,district\n"Acme\nDhanmondi",Dhaka\nNext,Feni\n');

    expect(records[1].fields).toEqual(['Acme\nDhanmondi', 'Dhaka']);
    expect(records[1].line).toBe(2);
    // The quoted newline advanced the physical line, so the next record starts
    // on line 4, which is what the operator sees in the spreadsheet.
    expect(records[2].fields).toEqual(['Next', 'Feni']);
    expect(records[2].line).toBe(4);
  });

  it('accepts CRLF records and a UTF-8 BOM', () => {
    const records = parseCsv('\uFEFFname,district\r\nAcme,Dhaka\r\n');
    expect(fields(records)).toEqual([
      ['name', 'district'],
      ['Acme', 'Dhaka'],
    ]);
  });

  it('returns no phantom record for a trailing newline and no record for empty input', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('name,district\nAcme,Dhaka\n')).toHaveLength(2);
  });

  it('rejects an unterminated quoted field with its starting line', () => {
    expect(() => parseCsv('name,district\n"Acme,Dhaka\n')).toThrow(/line 2/);
  });
});
