import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RecipientInput } from "../RecipientInput";
import type { MailContactDto } from "@/lib/api/mail";

afterEach(() => cleanup());

const contacts: MailContactDto[] = [
  { name: "Jeanne Exemple", email: "jeanne.exemple@example.test" },
  { name: "Wise Business", email: "noreply@wise.com" },
];

function Harness({ initial = "", onChangeSpy }: { initial?: string; onChangeSpy?: (v: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <RecipientInput
      value={v}
      onChange={(nv) => { setV(nv); onChangeSpy?.(nv); }}
      contacts={contacts}
      aria-label="Destinataires"
    />
  );
}

describe("RecipientInput", () => {
  it("affiche les suggestions filtrées sur le dernier jeton et complète au clic", () => {
    const onChange = vi.fn();
    render(<Harness onChangeSpy={onChange} />);
    const input = screen.getByLabelText("Destinataires");
    fireEvent.change(input, { target: { value: "jea" } });
    const sugg = screen.getByText(/jeanne\.exemple@example\.test/);
    expect(sugg).toBeTruthy();
    fireEvent.mouseDown(sugg);
    expect(onChange).toHaveBeenLastCalledWith("jeanne.exemple@example.test, ");
  });

  it("ne montre pas de suggestion si le dernier jeton est vide", () => {
    render(<Harness initial={"a@x.fr, "} />);
    fireEvent.focus(screen.getByLabelText("Destinataires"));
    expect(screen.queryByText(/jeanne\.exemple@example\.test/)).toBeNull();
  });

  it("complète le dernier jeton en conservant les précédents", () => {
    const onChange = vi.fn();
    render(<Harness initial={"a@x.fr, wis"} onChangeSpy={onChange} />);
    fireEvent.focus(screen.getByLabelText("Destinataires"));
    fireEvent.mouseDown(screen.getByText(/noreply@wise\.com/));
    expect(onChange).toHaveBeenLastCalledWith("a@x.fr, noreply@wise.com, ");
  });
});
