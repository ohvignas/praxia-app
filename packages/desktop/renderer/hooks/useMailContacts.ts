import { useEffect, useState } from "react";
import { getMailContacts, type MailContactDto } from "@/lib/api/mail";

/** Charge la liste des contacts du cabinet une fois (filtrage côté composant). */
export function useMailContacts(): readonly MailContactDto[] {
  const [contacts, setContacts] = useState<readonly MailContactDto[]>([]);
  useEffect(() => {
    let cancelled = false;
    getMailContacts()
      .then((r) => { if (!cancelled) setContacts(r.data); })
      .catch(() => { if (!cancelled) setContacts([]); });
    return () => { cancelled = true; };
  }, []);
  return contacts;
}
