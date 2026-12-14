"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContactForm, type ContactValues } from "@/components/app/contact-form";
import { updateMemberContactAction } from "../actions";

export function EditContact({ businessId, membershipId, values }: { businessId: string; membershipId: string; values: ContactValues }) {
  const t = useTranslations("people");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        {t("editContact")}
      </Button>
    );
  }
  return (
    <div className="max-w-md">
      <h2 className="mb-3 font-medium">{t("editContact")}</h2>
      <ContactForm
        values={values}
        save={(changes) => updateMemberContactAction(businessId, { ...changes, membershipId })}
        onSaved={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
