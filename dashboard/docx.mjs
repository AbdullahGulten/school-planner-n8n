// Reads the text of a Word file on this PC. A .docx is a zip file with XML in it.
import { inflateRawSync } from 'node:zlib';

const MAX_XML = 20_000_000;

function unzip(buffer, wanted) {
  const end = buffer.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) return undefined;
  let entry = buffer.readUInt32LE(end + 16);
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i--) {
    const method = buffer.readUInt16LE(entry + 10);
    const size = buffer.readUInt32LE(entry + 20);
    const nameLength = buffer.readUInt16LE(entry + 28);
    const name = buffer.toString('utf8', entry + 46, entry + 46 + nameLength);
    if (name === wanted) {
      const header = buffer.readUInt32LE(entry + 42);
      const start = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
      const data = buffer.subarray(start, start + size);
      return (method === 0 ? data : inflateRawSync(data, { maxOutputLength: MAX_XML })).toString('utf8');
    }
    entry += 46 + nameLength + buffer.readUInt16LE(entry + 30) + buffer.readUInt16LE(entry + 32);
  }
  return undefined;
}

// Returns undefined if this is not a Word file.
export function readDocx(buffer) {
  let xml;
  try {
    xml = unzip(buffer, 'word/document.xml');
  } catch {
    return undefined;
  }
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return xml
    ?.replace(/<w:instrText[^>]*>[^<]*<\/w:instrText>/g, '')
    .replace(/<w:(tab|br)\/>/g, ' ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => entities[name])
    .split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

// The parts of a learning story that say what must be ready. The rest, such as the
// context, often has details of the client and is not needed for a checklist.
const KEEP = ['learning goal', 'research question', 'result', 'evidence', 'leerdoel', 'onderzoeksvraag', 'resultaat', 'bewijs'];
const OTHER = ['context', 'learning outcomes', 'method', 'activities', 'validation', 'reflection', 'feedback',
  'leeruitkomsten', 'methode', 'activiteiten', 'validatie', 'reflectie'];

// Returns the whole text if the headings are not there.
export function pickSections(text) {
  let keeping = false;
  const lines = text.split('\n').filter((line) => {
    const heading = line.toLowerCase().replace(/:$/, '');
    if (KEEP.includes(heading)) keeping = true;
    else if (OTHER.includes(heading)) keeping = false;
    return keeping;
  });
  return lines.length ? lines.join('\n') : text;
}
