import { StringDecoder } from "node:string_decoder";

/**
 * Itère les lignes d'un flux JSONL en découpant **uniquement** sur `\n` (LF).
 *
 * Remplace `readline.createInterface` pour les artefacts de pack : sous Node ≥ 24
 * (embarqué par Electron ≥ 41), `readline` traite aussi `U+2028`/`U+2029`
 * (séparateurs de ligne/paragraphe Unicode) comme des fins de ligne. Or ces
 * caractères sont fréquents et **valides** à l'intérieur des chaînes JSON du
 * corpus juridique : `readline` coupait alors un enregistrement en plein milieu
 * d'une string, cassant la validation et l'indexation du pack (« Unterminated
 * string »). JSONL est défini comme délimité par `\n` ; on s'y tient strictement.
 *
 * - Décode l'UTF-8 en gérant les caractères multi-octets à cheval sur deux chunks.
 * - Accepte un flux d'octets (`Buffer`) ou de chaînes (stream ouvert en `utf8`).
 * - Retire un éventuel `\r` final (compatibilité `\r\n`), comme le faisait
 *   `createInterface({ crlfDelay: Infinity })`.
 */
export async function* iterateJsonlLines(
  input: NodeJS.ReadableStream,
): AsyncGenerator<string> {
  const decoder = new StringDecoder("utf8");
  let buffer = "";

  for await (const chunk of input as AsyncIterable<Buffer | string>) {
    buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);

    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      yield stripTrailingCarriageReturn(buffer.slice(0, newlineIndex));
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf("\n");
    }
  }

  buffer += decoder.end();
  if (buffer.length > 0) {
    yield stripTrailingCarriageReturn(buffer);
  }
}

function stripTrailingCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}
