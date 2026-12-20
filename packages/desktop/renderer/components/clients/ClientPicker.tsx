import { useMemo, useState } from "react";
import { ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ClientDto } from "@/lib/api/clients";

export interface ClientPick {
  id: string;
  name: string;
}

export interface ClientPickerProps {
  clients: readonly ClientDto[];
  loading?: boolean;
  value: ClientPick | null;
  onChange: (client: ClientPick) => void;
  onCreateNew: () => void;
  /** Champ obligatoire en erreur : id du message d'erreur affiché sous le champ. */
  errorId?: string;
  required?: boolean;
}

export function ClientPicker({
  clients,
  loading,
  value,
  onChange,
  onCreateNew,
  errorId,
  required,
}: ClientPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => c.name.toLowerCase().includes(q));
  }, [clients, query]);

  function pick(client: ClientPick) {
    onChange(client);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="relative">
      <button
        id="new-case-client"
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-label="Client"
        aria-controls="client-picker-list"
        aria-required={required || undefined}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-left text-[13px] shadow-sm",
          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          value ? "text-foreground" : "text-muted-foreground",
        )}
      >
        <span className="truncate">{value?.name ?? "Choisir un client"}</span>
        <ChevronsUpDown size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div
          id="client-picker-list"
          role="listbox"
          aria-label="Clients"
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-border bg-card shadow-lg"
        >
          <input
            type="search"
            aria-label="Rechercher un client"
            placeholder="Rechercher par nom…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 w-full border-b border-border bg-background px-3 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <div className="max-h-48 overflow-y-auto py-1">
            {loading ? (
              <p className="px-3 py-2 text-[12.5px] text-muted-foreground">Chargement…</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-2 text-[12.5px] text-muted-foreground">Aucun client</p>
            ) : (
              filtered.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={value?.id === c.id}
                  onClick={() => pick({ id: c.id, name: c.name })}
                  className={cn(
                    "flex w-full px-3 py-1.5 text-left text-[13px] hover:bg-muted",
                    value?.id === c.id ? "bg-muted font-medium text-foreground" : "text-foreground",
                  )}
                >
                  {c.name}
                </button>
              ))
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setQuery("");
              onCreateNew();
            }}
            className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-[13px] text-foreground hover:bg-muted"
          >
            <Plus size={14} strokeWidth={1.5} />
            Créer un nouveau client
          </button>
        </div>
      )}
    </div>
  );
}
