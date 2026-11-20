// RFC 4180 CSV, small enough to audit. It supports quoted fields, escaped
// quotes (""), commas and newlines inside quotes, CRLF or LF record endings and
// a UTF-8 BOM. It returns the physical line each record started on, so a
// rejected row can be pointed at in the operator's spreadsheet.
//
// Lenient choices: a quote in the middle of an unquoted field is kept as a
// literal character, and a trailing newline does not create an extra record.
export function parseCsv(text) {
  if (typeof text !== 'string') throw new Error('CSV input must be text.');
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records = [];

  let index = 0;
  let line = 1;
  let recordLine = 1;
  let field = '';
  let fields = [];
  let inQuotes = false;
  let started = false;

  const endRecord = () => {
    fields.push(field);
    records.push({ line: recordLine, fields });
    fields = [];
    field = '';
    started = false;
  };

  while (index < source.length) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
        } else {
          inQuotes = false;
          index += 1;
        }
        started = true;
        continue;
      }
      if (char === '\r' && source[index + 1] === '\n') {
        field += '\r\n';
        line += 1;
        index += 2;
        started = true;
        continue;
      }
      if (char === '\n') {
        field += '\n';
        line += 1;
        index += 1;
        started = true;
        continue;
      }
      field += char;
      index += 1;
      started = true;
      continue;
    }

    if (char === '"' && field === '') {
      inQuotes = true;
      started = true;
      index += 1;
      continue;
    }

    if (char === ',') {
      fields.push(field);
      field = '';
      started = true;
      index += 1;
      continue;
    }

    if (char === '\r' || char === '\n') {
      endRecord();
      index += char === '\r' && source[index + 1] === '\n' ? 2 : 1;
      line += 1;
      recordLine = line;
      continue;
    }

    field += char;
    index += 1;
    started = true;
  }

  if (inQuotes) throw new Error(`Unterminated quoted field starting on line ${recordLine}.`);
  if (started || fields.length) endRecord();

  return records;
}
