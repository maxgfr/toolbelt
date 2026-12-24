import { useComputed } from "@preact/signals";
import { Badge } from "../../../app/kit";
import { useToolState } from "../../../app/state";
import { Button, Segmented, TextBox, Toggle } from "../../../app/ui";
import { fmt, l, tr } from "../../../i18n";
import { formatPath } from "../_shared";
import { ParseNote } from "../_ui";
import { parseExactJson, parseTypedJson } from "../json/logic";
import { inferSchema, isSchema, schemaErrorMessage as message, validate } from "./logic";

type Mode = "generate" | "validate";

const T = {
  generate: l("Sample → schema", "Exemple → schéma", "Beispiel → Schema"),
  validate: l("Validate", "Valider", "Validieren"),
  sample: l("JSON sample", "Exemple JSON", "JSON-Beispiel"),
  samplePh: l(
    'Paste a JSON sample, e.g. {"id": 1, "email": "ann@example.com", "tags": ["a"]}',
    'Colle un exemple JSON, par ex. {"id": 1, "email": "ann@example.com", "tags": ["a"]}',
    'Füge ein JSON-Beispiel ein, z. B. {"id": 1, "email": "ann@example.com", "tags": ["a"]}',
  ),
  schema: l("JSON Schema", "JSON Schema", "JSON Schema"),
  schemaPh: l(
    'Paste a JSON Schema, e.g. {"type": "object", "required": ["id"]}',
    'Colle un JSON Schema, par ex. {"type": "object", "required": ["id"]}',
    'Füge ein JSON Schema ein, z. B. {"type": "object", "required": ["id"]}',
  ),
  doc: l("JSON document", "Document JSON", "JSON-Dokument"),
  docPh: l(
    "Paste the JSON to check…",
    "Colle le JSON à vérifier…",
    "Füge das zu prüfende JSON ein…",
  ),
  formats: l(
    "Detect formats (date-time, email, uri…)",
    "Détecter les formats (date-time, email, uri…)",
    "Formate erkennen (date-time, email, uri…)",
  ),
  strict: l(
    "No extra keys (additionalProperties: false)",
    "Aucune clé en plus (additionalProperties: false)",
    "Keine zusätzlichen Schlüssel (additionalProperties: false)",
  ),
  checkFormats: l("Check formats", "Vérifier les formats", "Formate prüfen"),
  useIt: l("Validate with this schema", "Valider avec ce schéma", "Mit diesem Schema validieren"),
  valid: l("Valid JSON", "JSON valide", "Gültiges JSON"),
  notSchema: l(
    "A schema must be a JSON object (or true / false).",
    "Un schéma doit être un objet JSON (ou true / false).",
    "Ein Schema muss ein JSON-Objekt sein (oder true / false).",
  ),
  ok: l(
    "The document matches the schema.",
    "Le document respecte le schéma.",
    "Das Dokument entspricht dem Schema.",
  ),
  errors: l("{n} errors", "{n} erreurs", "{n} Fehler"),
  oneError: l("1 error", "1 erreur", "1 Fehler"),
  path: l("Path", "Chemin", "Pfad"),
  problem: l("Problem", "Problème", "Problem"),
  hint: l(
    "Draft 2020-12. Keys missing from some array items are not required; integers and other numbers are told apart.",
    "Draft 2020-12. Les clés absentes de certains éléments d'un tableau ne sont pas requises ; les entiers sont distingués des autres nombres.",
    "Draft 2020-12. Schlüssel, die in manchen Array-Elementen fehlen, sind nicht erforderlich; Ganzzahlen werden von anderen Zahlen unterschieden.",
  ),
  support: l(
    "Supported: type, enum, const, properties, required, additionalProperties, patternProperties, items, prefixItems, min/max*, pattern, format, uniqueItems, allOf/anyOf/oneOf/not, if/then/else, $ref inside the schema.",
    "Pris en charge : type, enum, const, properties, required, additionalProperties, patternProperties, items, prefixItems, min/max*, pattern, format, uniqueItems, allOf/anyOf/oneOf/not, if/then/else, $ref interne au schéma.",
    "Unterstützt: type, enum, const, properties, required, additionalProperties, patternProperties, items, prefixItems, min/max*, pattern, format, uniqueItems, allOf/anyOf/oneOf/not, if/then/else, $ref innerhalb des Schemas.",
  ),
};

export default function JsonSchema() {
  const mode = useToolState<Mode>("mode", "generate");
  const sample = useToolState("sample", "");
  const formats = useToolState("formats", true);
  const strict = useToolState("strict", false);
  const schemaText = useToolState("schema", "");
  const docText = useToolState("doc", "");
  const checkFormats = useToolState("checkFormats", true);

  const parsedSample = useComputed(() =>
    sample.value.trim() ? parseTypedJson(sample.value) : null,
  );
  const generated = useComputed(() => {
    const p = parsedSample.value;
    if (!p?.ok) return "";
    return JSON.stringify(
      inferSchema(p.value, { formats: formats.value, strict: strict.value }),
      null,
      2,
    );
  });
  const parsedSchema = useComputed(() =>
    schemaText.value.trim() ? parseExactJson(schemaText.value) : null,
  );
  const parsedDoc = useComputed(() =>
    docText.value.trim() ? parseExactJson(docText.value) : null,
  );
  const result = useComputed(() => {
    const s = parsedSchema.value;
    const d = parsedDoc.value;
    if (!s?.ok || !d?.ok || !isSchema(s.value)) return null;
    return validate(d.value, s.value, { formats: checkFormats.value });
  });

  const ps = parsedSample.value;
  const sc = parsedSchema.value;
  const dc = parsedDoc.value;
  const res = result.value;

  return (
    <>
      <div class="row">
        <Segmented<Mode>
          value={mode.value}
          onChange={(v) => {
            mode.value = v;
          }}
          options={[
            { value: "generate", label: tr(T.generate) },
            { value: "validate", label: tr(T.validate) },
          ]}
        />
        {mode.value === "generate" ? (
          <>
            <Toggle
              checked={formats.value}
              onChange={(v) => {
                formats.value = v;
              }}
              label={tr(T.formats)}
            />
            <Toggle
              checked={strict.value}
              onChange={(v) => {
                strict.value = v;
              }}
              label={tr(T.strict)}
            />
          </>
        ) : (
          <Toggle
            checked={checkFormats.value}
            onChange={(v) => {
              checkFormats.value = v;
            }}
            label={tr(T.checkFormats)}
          />
        )}
      </div>
      {mode.value === "generate" ? (
        <div class="grid-2">
          <TextBox
            label={tr(T.sample)}
            value={sample.value}
            onInput={(v) => {
              sample.value = v;
            }}
            placeholder={tr(T.samplePh)}
            accept=".json,application/json,text/plain"
            rows={22}
            wrap={false}
            invalid={ps ? !ps.ok : false}
            note={ps ? <ParseNote error={ps.ok ? null : ps} ok={tr(T.valid)} /> : null}
          />
          <TextBox
            label={tr(T.schema)}
            value={generated.value}
            readOnly
            rows={22}
            wrap={false}
            downloadName="schema.json"
            actions={
              generated.value ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="check"
                  onClick={() => {
                    schemaText.value = generated.value;
                    docText.value = sample.value;
                    mode.value = "validate";
                  }}
                >
                  {tr(T.useIt)}
                </Button>
              ) : null
            }
            note={<span class="muted">{tr(T.hint)}</span>}
          />
        </div>
      ) : (
        <>
          <div class="grid-2">
            <TextBox
              label={tr(T.schema)}
              value={schemaText.value}
              onInput={(v) => {
                schemaText.value = v;
              }}
              placeholder={tr(T.schemaPh)}
              accept=".json,application/json,application/schema+json,text/plain"
              rows={18}
              wrap={false}
              invalid={sc ? !sc.ok || !isSchema(sc.value) : false}
              note={
                sc ? (
                  !sc.ok ? (
                    <ParseNote error={sc} />
                  ) : !isSchema(sc.value) ? (
                    <span class="error">{tr(T.notSchema)}</span>
                  ) : null
                ) : (
                  <span class="muted">{tr(T.support)}</span>
                )
              }
            />
            <TextBox
              label={tr(T.doc)}
              value={docText.value}
              onInput={(v) => {
                docText.value = v;
              }}
              placeholder={tr(T.docPh)}
              accept=".json,application/json,text/plain"
              rows={18}
              wrap={false}
              invalid={dc ? !dc.ok : false}
              note={dc && !dc.ok ? <ParseNote error={dc} /> : null}
            />
          </div>
          {res &&
            (res.length === 0 ? (
              <p>
                <Badge kind="ok">{tr(T.ok)}</Badge>
              </p>
            ) : (
              <div class="stack">
                <p>
                  <Badge kind="bad">
                    {res.length === 1
                      ? tr(T.oneError)
                      : tr(T.errors).replace("{n}", fmt(res.length))}
                  </Badge>
                </p>
                <div class="table-wrap json-schema-errors">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>{tr(T.path)}</th>
                        <th>{tr(T.problem)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.map((e, i) => (
                        <tr key={i}>
                          <td class="mono json-schema-path">{formatPath(e.path)}</td>
                          <td class="json-schema-msg">{message(e)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
        </>
      )}
    </>
  );
}
