import { useSignal } from "@preact/signals";
import {
  Button,
  downloadBlob,
  ErrorNote,
  Field,
  FileDrop,
  pickFiles,
  Segmented,
  TextBox,
  Toggle,
} from "../../../app/ui";
import { l, tr } from "../../../i18n";
import { fromUtf8, isUtf8, utf8 } from "../_shared";
import { errMsg } from "../_ui";
import { armor, dearmor } from "./logic";
import { generateKeyPair, MAX_PUBLIC_KEY_PAYLOAD, openWith, sealTo } from "./public-key";

type Mode = "encrypt" | "decrypt";
type Source = "text" | "file";
const T = {
  description: l(
    "PQBox hybrid ML-KEM-1024 + P-384. Share the recipient's public key, never their private key. This mode uses raw PQBox boxes compatible with the CLI.",
    "PQBox hybride ML-KEM-1024 + P-384. Partage la clé publique du destinataire, jamais sa clé privée. Ce mode utilise les boîtes PQBox brutes, compatibles avec le CLI.",
    "PQBox Hybrid ML-KEM-1024 + P-384. Nur den öffentlichen Schlüssel teilen, nie den privaten. Dieses Format ist mit der CLI kompatibel.",
  ),
  generate: l(
    "Generate PQBox key pair",
    "Générer une paire de clés PQBox",
    "PQBox-Schlüsselpaar erzeugen",
  ),
  publicKey: l("Public key (Base64)", "Clé publique (Base64)", "Öffentlicher Schlüssel (Base64)"),
  secretKey: l("Private key (Base64)", "Clé privée (Base64)", "Privater Schlüssel (Base64)"),
  saveSecret: l(
    "Download private key",
    "Télécharger la clé privée",
    "Privaten Schlüssel herunterladen",
  ),
  importSecret: l(
    "Open private key file",
    "Ouvrir un fichier de clé privée",
    "Private Schlüsseldatei öffnen",
  ),
  secretNote: l(
    "Keep the private key safe. It is not saved by this tool; losing it means losing access. Never share it.",
    "Conserve la clé privée en sécurité. L'outil ne la sauvegarde pas ; si tu la perds, les données sont perdues. Ne la partage jamais.",
    "Privaten Schlüssel sicher aufbewahren. Er wird nicht gespeichert; ohne ihn gehen die Daten verloren. Nicht teilen.",
  ),
  show: l("Show private key", "Afficher la clé privée", "Privaten Schlüssel anzeigen"),
  mode: l("Mode", "Mode", "Modus"),
  encrypt: l("Encrypt", "Chiffrer", "Verschlüsseln"),
  decrypt: l("Decrypt", "Déchiffrer", "Entschlüsseln"),
  source: l("Source", "Source", "Quelle"),
  text: l("Text", "Texte", "Text"),
  file: l("File", "Fichier", "Datei"),
  input: l("Text to encrypt", "Texte à chiffrer", "Zu verschlüsselnder Text"),
  box: l("PQBox ciphertext (Base64)", "Chiffré PQBox (Base64)", "PQBox-Chiffrat (Base64)"),
  plain: l("Decrypted text", "Texte déchiffré", "Entschlüsselter Text"),
  drop: l(
    "Choose or drop a file (up to 16 MiB)",
    "Choisir ou déposer un fichier (16 Mio maximum)",
    "Datei auswählen oder ablegen (bis 16 MiB)",
  ),
  tooLarge: l(
    "File is over the 16 MiB limit.",
    "Le fichier dépasse la limite de 16 Mio.",
    "Datei überschreitet 16 MiB.",
  ),
  download: l("Download result", "Télécharger le résultat", "Ergebnis herunterladen"),
  note: l(
    "All operations are local. Raw PQBox objects do not store the original file name. Verify the recipient's public key through a trusted channel.",
    "Tout reste local. Les boîtes PQBox brutes ne stockent pas le nom de fichier d'origine. Vérifie la clé publique du destinataire via un canal de confiance.",
    "Alles bleibt lokal. PQBox-Objekte speichern den ursprünglichen Dateinamen nicht. Den öffentlichen Schlüssel über einen vertrauenswürdigen Kanal prüfen.",
  ),
};
export default function PublicKeyView() {
  const mode = useSignal<Mode>("encrypt");
  const source = useSignal<Source>("text");
  const publicKey = useSignal("");
  const privateKey = useSignal("");
  const show = useSignal(false);
  const text = useSignal("");
  const file = useSignal<{ name: string; data: Uint8Array } | null>(null);
  const output = useSignal<Uint8Array | null>(null);
  const error = useSignal<string | null>(null);
  const busy = useSignal(false);
  const revision = useSignal(0);
  const isEnc = mode.value === "encrypt";
  function clearOutput() {
    revision.value++;
    output.value?.fill(0);
    output.value = null;
    error.value = null;
  }
  function generate() {
    clearOutput();
    try {
      const keys = generateKeyPair();
      publicKey.value = keys.publicKey;
      privateKey.value = keys.privateKey;
      show.value = false;
    } catch (err) {
      error.value = errMsg(err);
    }
  }
  async function run() {
    clearOutput();
    busy.value = true;
    const started = revision.value;
    try {
      await new Promise((r) => setTimeout(r, 30));
      if (revision.value !== started) return;
      let data: Uint8Array;
      if (source.value === "file" && file.value) {
        const bytes = file.value.data;
        data =
          !isEnc && !(bytes[0] === 0x50 && bytes[1] === 0x51 && bytes[2] === 0x42) && isUtf8(bytes)
            ? dearmor(fromUtf8(bytes))
            : bytes.slice();
      } else data = isEnc ? utf8(text.value) : dearmor(text.value);
      try {
        output.value = isEnc ? sealTo(publicKey.value, data) : openWith(privateKey.value, data);
      } finally {
        data.fill(0);
      }
    } catch (err) {
      error.value = errMsg(err);
    } finally {
      busy.value = false;
    }
  }
  const result = output.value;
  return (
    <>
      <p class="muted small">{tr(T.description)}</p>
      <div class="row">
        <Button onClick={generate} disabled={busy.value}>
          {tr(T.generate)}
        </Button>
        {privateKey.value && (
          <Button
            variant="ghost"
            icon="download"
            onClick={() =>
              downloadBlob(new Blob([`${privateKey.value}\n`], { type: "text/plain" }), "pqbox.sec")
            }
          >
            {tr(T.saveSecret)}
          </Button>
        )}
      </div>
      <TextBox
        label={tr(T.publicKey)}
        value={publicKey.value}
        onInput={(v) => {
          publicKey.value = v;
          clearOutput();
        }}
        rows={3}
        downloadName="pqbox.pub"
      />
      <Field label={tr(T.secretKey)} hint={tr(T.secretNote)}>
        <input
          class="input mono"
          type={show.value ? "text" : "password"}
          aria-label={tr(T.secretKey)}
          value={privateKey.value}
          autocomplete="off"
          spellcheck={false}
          onInput={(e) => {
            privateKey.value = e.currentTarget.value;
            clearOutput();
          }}
        />
      </Field>
      <div class="row">
        <Button
          variant="ghost"
          icon="upload"
          onClick={async () => {
            const selected = (await pickFiles(".sec,.txt"))[0];
            if (!selected) return;
            clearOutput();
            if (selected.size > 32768) {
              error.value = tr(T.tooLarge);
              return;
            }
            const bytes = new Uint8Array(await selected.arrayBuffer());
            try {
              privateKey.value =
                bytes[0] === 0x50 && bytes[1] === 0x51 && bytes[2] === 0x42
                  ? armor(bytes)
                  : fromUtf8(bytes, true).trim();
              show.value = false;
            } catch (err) {
              error.value = errMsg(err);
            } finally {
              bytes.fill(0);
            }
          }}
        >
          {tr(T.importSecret)}
        </Button>
        <Toggle
          checked={show.value}
          onChange={(v) => {
            show.value = v;
          }}
          label={tr(T.show)}
        />
      </div>
      <div class="row">
        <Segmented<Mode>
          label={tr(T.mode)}
          value={mode.value}
          onChange={(v) => {
            mode.value = v;
            text.value = "";
            file.value = null;
            clearOutput();
          }}
          options={[
            { value: "encrypt", label: tr(T.encrypt) },
            { value: "decrypt", label: tr(T.decrypt) },
          ]}
        />
        <Segmented<Source>
          label={tr(T.source)}
          value={source.value}
          onChange={(v) => {
            source.value = v;
            file.value = null;
            clearOutput();
          }}
          options={[
            { value: "text", label: tr(T.text) },
            { value: "file", label: tr(T.file) },
          ]}
        />
      </div>
      {source.value === "text" ? (
        <TextBox
          label={tr(isEnc ? T.input : T.box)}
          value={text.value}
          onInput={(v) => {
            text.value = v;
            clearOutput();
          }}
          rows={6}
          files={false}
        />
      ) : (
        <FileDrop
          label={file.value?.name ?? tr(T.drop)}
          onFiles={async (files) => {
            clearOutput();
            const f = files[0];
            if (!f) return;
            if (f.size > MAX_PUBLIC_KEY_PAYLOAD + (isEnc ? 0 : 4096)) {
              file.value = null;
              error.value = tr(T.tooLarge);
              return;
            }
            file.value = { name: f.name, data: new Uint8Array(await f.arrayBuffer()) };
          }}
        />
      )}
      <div class="row">
        <Button
          variant="primary"
          onClick={run}
          disabled={
            busy.value ||
            !(isEnc ? publicKey.value : privateKey.value) ||
            (source.value === "file" && !file.value) ||
            (!isEnc && source.value === "text" && !text.value)
          }
        >
          {tr(isEnc ? T.encrypt : T.decrypt)}
        </Button>
      </div>
      <ErrorNote error={error.value} />
      {result && (
        <>
          {source.value === "text" && (isEnc || isUtf8(result)) && (
            <TextBox
              label={tr(isEnc ? T.box : T.plain)}
              value={isEnc ? armor(result, true) : fromUtf8(result)}
              readOnly
              rows={6}
            />
          )}
          <Button
            icon="download"
            onClick={() =>
              downloadBlob(
                new Blob([new Uint8Array(result)], { type: "application/octet-stream" }),
                isEnc ? `${file.value?.name ?? "message"}.pqbox` : "decrypted.bin",
              )
            }
          >
            {tr(T.download)}
          </Button>
        </>
      )}
      <p class="muted small">{tr(T.note)}</p>
    </>
  );
}
