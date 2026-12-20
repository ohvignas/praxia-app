import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { MailContactDto } from "@/lib/api/mail";

interface RecipientInputProps {
  value: string;
  onChange: (value: string) => void;
  contacts: readonly MailContactDto[];
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
  className?: string;
}

/** Dernier jeton = texte après la dernière virgule (sans espaces de bord). */
function lastToken(value: string): string {
  const idx = value.lastIndexOf(",");
  return (idx === -1 ? value : value.slice(idx + 1)).trim();
}

/** Remplace le dernier jeton par `email` + « , » en conservant les précédents. */
function applyContact(value: string, email: string): string {
  const idx = value.lastIndexOf(",");
  const head = idx === -1 ? "" : value.slice(0, idx + 1) + " ";
  return `${head}${email}, `;
}

export function RecipientInput(props: RecipientInputProps): JSX.Element {
  const { value, onChange, contacts, placeholder, id, className } = props;
  const ariaLabel = props["aria-label"];
  const [open, setOpen] = useState(false);

  const token = lastToken(value).toLowerCase();
  const suggestions =
    token.length === 0
      ? []
      : contacts
          .filter((c) => c.email.toLowerCase().includes(token) || (c.name ?? "").toLowerCase().includes(token))
          .slice(0, 6);

  return (
    <div className="relative">
      <Input
        id={id}
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder}
        className={className}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-md border border-border bg-popover py-1 shadow-md">
          {suggestions.map((c) => (
            <li key={c.email}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(applyContact(value, c.email));
                  setOpen(false);
                }}
                className="flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-muted"
              >
                {c.name && <span className="text-[13px] text-foreground">{c.name}</span>}
                <span className="text-[12px] text-muted-foreground">{c.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
