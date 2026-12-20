import { useEffect, useMemo, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import type { MailAttachmentDto } from "@/lib/api/mail";
import { fetchAttachmentBlob } from "@/lib/api/mail";
import { liensInertes } from "@/lib/liens-inertes";
import { buildEmailSrcdoc, hasRemoteVisuals, resolveInlineCidImages } from "./email-html";

interface EmailBodyProps {
  html: string;
  attachments: readonly MailAttachmentDto[];
  showImages: boolean;
  onShowImages: () => void;
}

export function EmailBody({ html, attachments, showImages, onShowImages }: EmailBodyProps): JSX.Element {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const attachmentKey = useMemo(
    () => attachments.map((a) => `${a.id}:${a.content_id ?? ""}`).join("|"),
    [attachments],
  );
  const [srcdoc, setSrcdoc] = useState(() => buildEmailSrcdoc(html, showImages));

  useEffect(() => {
    setSrcdoc(buildEmailSrcdoc(html, showImages));
  }, [html, showImages]);

  // Enrichissement cid: en arrière-plan (images inline déjà autorisées).
  useEffect(() => {
    if (!showImages || !/\bcid:/i.test(html)) return;

    let revoke = (): void => {};
    let cancelled = false;
    void resolveInlineCidImages(html, attachments, fetchAttachmentBlob)
      .then(({ html: withCid, revoke: rev }) => {
        if (cancelled) {
          rev();
          return;
        }
        revoke = rev;
        setSrcdoc(buildEmailSrcdoc(withCid, true));
      })
      .catch(() => {
        /* garde le rendu synchrone */
      });

    return () => {
      cancelled = true;
      revoke();
    };
  }, [html, showImages, attachmentKey, attachments]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!liensInertes() && !showImages && hasRemoteVisuals(html) && (
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-[12.5px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <ImageOff className="size-3.5 shrink-0" strokeWidth={1.5} />
            Images distantes bloquées (protection de la vie privée).
          </span>
          <button
            type="button"
            onClick={onShowImages}
            className="shrink-0 font-medium text-foreground hover:underline"
          >
            Afficher les images
          </button>
        </div>
      )}
      <iframe
        ref={iframeRef}
        title="Corps de l'email"
        sandbox=""
        srcDoc={srcdoc}
        className="min-h-0 w-full flex-1 rounded-md border-0 bg-white"
      />
    </div>
  );
}
