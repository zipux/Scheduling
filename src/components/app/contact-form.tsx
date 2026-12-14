"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/app/field-error";
import { useAction } from "@/components/app/use-action";
import type { ActionResult } from "@/server/action";

export interface ContactValues {
  phone: string;
  address: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
}
type Field = keyof ContactValues;

/**
 * Phone, address and emergency contact: on Account for yourself, and on a person's
 * page for their manager. Only the fields that were edited are sent, so saving a
 * phone number from a page opened earlier can't undo someone else's new address.
 */
export function ContactForm({
  values,
  save,
  own,
  onSaved,
  onCancel,
}: {
  values: ContactValues;
  save: (changes: Partial<ContactValues>) => Promise<ActionResult>;
  /** Editing your own details: lets the browser fill them in. */
  own?: boolean;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("profile");
  const router = useRouter();
  const { pending, fieldErrors, run } = useAction();
  const [edits, setEdits] = useState<Partial<ContactValues>>({});
  // Once the saved details come back from the server, show those.
  const current = JSON.stringify(values);
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setEdits({});
  }

  const field = (f: Field, label: string, autoComplete: string, tel = false) => (
    <div className="space-y-2">
      <Label htmlFor={`contact-${f}`}>{label}</Label>
      <Input
        id={`contact-${f}`}
        type={tel ? "tel" : "text"}
        inputMode={tel ? "tel" : undefined}
        autoComplete={own ? autoComplete : "off"}
        value={edits[f] ?? values[f]}
        aria-invalid={fieldErrors[f] ? true : undefined}
        onChange={(e) => setEdits((x) => ({ ...x, [f]: e.target.value }))}
      />
      <FieldError errors={fieldErrors[f]} />
    </div>
  );

  return (
    <form
      noValidate
      className="space-y-4"
      data-testid="contact-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => save(edits),
          () => {
            router.refresh();
            onSaved?.();
          },
          { success: t("contactSaved") },
        );
      }}
    >
      {field("phone", t("phone"), "tel", true)}
      {field("address", t("address"), "street-address")}
      <fieldset className="space-y-4 rounded-lg border p-4">
        <legend className="px-1 text-sm font-medium">{t("emergencyContact")}</legend>
        {field("emergencyContactName", t("ecName"), "off")}
        {field("emergencyContactRelation", t("ecRelation"), "off")}
        {field("emergencyContactPhone", t("ecPhone"), "off", true)}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {t("saveContact")}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("cancelContact")}
          </Button>
        )}
      </div>
    </form>
  );
}
