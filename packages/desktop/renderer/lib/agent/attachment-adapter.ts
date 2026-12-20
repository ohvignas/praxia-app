import type {
  AttachmentAdapter,
  PendingAttachment,
  CompleteAttachment,
} from "@assistant-ui/react";
import { uploadCaseDocument } from "@/lib/api/cases";

const MAX_SIZE = 20 * 1024 * 1024; // 20 Mo

/**
 * Pièces jointes du chat dossier : déposer un fichier l'ajoute au dossier courant
 * (POST /v1/cases/:id/documents/upload). Le modèle local est texte seul — on
 * n'envoie PAS les octets au modèle : `send` téléverse puis renvoie une simple
 * note texte « [Pièce ajoutée au dossier : X] ».
 */
export function caseAttachmentAdapter(caseId: string): AttachmentAdapter {
  return {
    accept: "application/pdf,image/*,text/plain",

    add({ file }: { file: File }): Promise<PendingAttachment> {
      if (file.size > MAX_SIZE) {
        throw new Error("Fichier trop volumineux (max 20 Mo).");
      }
      return Promise.resolve({
        id: crypto.randomUUID(),
        type: "document",
        name: file.name,
        contentType: file.type,
        file,
        status: { type: "requires-action", reason: "composer-send" },
      });
    },

    async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
      // Téléverse le fichier comme pièce du dossier (lève en cas d'échec :
      // assistant-ui remonte l'erreur via l'événement composer.attachmentAddError).
      const { data } = await uploadCaseDocument(caseId, attachment.file);
      // Le serveur ignore silencieusement certains fichiers (ex: nom commençant
      // par un point) en renvoyant une liste vide : on lève pour ne pas afficher
      // « Pièce ajoutée » alors que rien n'a été enregistré.
      if (data.length === 0) {
        throw new Error(`Le fichier « ${attachment.name} » n'a pas pu être ajouté au dossier.`);
      }
      return {
        id: attachment.id,
        type: "document",
        name: attachment.name,
        status: { type: "complete" },
        content: [
          { type: "text", text: `[Pièce ajoutée au dossier : ${attachment.name}]` },
        ],
      };
    },

    async remove(): Promise<void> {
      // Rien à nettoyer : le téléversement n'a lieu que dans `send`.
    },
  };
}
