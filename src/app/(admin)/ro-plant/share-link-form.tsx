"use client";

import { startTransition, useActionState, useCallback, useState } from "react";

import { FormError, FormField, SubmitButton, useActionToast } from "@/components/app/form-bits";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { initialActionState } from "@/lib/action";

import { createShareLinkAction } from "./actions";

const DEFAULT_VALIDITY = "7d";
const VALIDITY = [
  { value: "1h", label: "1 hour" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "date", label: "Until a date…" },
  { value: "permanent", label: "Permanent (until removed)" },
];

export function ShareLinkForm({ today }: { today: string }) {
  const [state, submit, pending] = useActionState(createShareLinkAction, initialActionState);
  const [validity, setValidity] = useState(DEFAULT_VALIDITY);
  // A new key remounts the form, so it starts blank after a link is created.
  const [formKey, setFormKey] = useState(0);
  useActionToast(
    state,
    useCallback(() => {
      setValidity(DEFAULT_VALIDITY);
      setFormKey((k) => k + 1);
    }, []),
  );
  const fe = state.fieldErrors ?? {};

  return (
    <form
      key={formKey}
      // Submitted by hand rather than with `action`: React resets an action
      // form even when the server rejects it, which would put the dropdown
      // back to its default while the date field stays open.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => submit(fd));
      }}
      className="flex flex-col gap-3"
    >
      <FormField label="Who is it for?" htmlFor="sl-label" error={fe.label} hint="Clients don't see this name." required>
        <Input id="sl-label" name="label" maxLength={150} required placeholder="Client or company name" />
      </FormField>
      <FormField label="Link works for" htmlFor="sl-validity" error={fe.validity} required>
        <NativeSelect id="sl-validity" name="validity" value={validity} onChange={(e) => setValidity(e.target.value)} options={VALIDITY} />
      </FormField>
      {validity === "date" ? (
        <FormField label="Last day" htmlFor="sl-until" error={fe.until} hint="Works until the end of this day." required>
          <Input id="sl-until" name="until" type="date" min={today} required />
        </FormField>
      ) : null}
      <FormError state={state} />
      <SubmitButton size="lg" disabled={pending}>Create link</SubmitButton>
    </form>
  );
}
