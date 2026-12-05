import { useId } from "react";
import { PhoneSettings } from "../../feed/PhoneSettings";
import { SectionHead } from "./SectionHead";
import { t } from "../../strings";

/** Settings › Phone: pairing a phone on the same Wi-Fi, and the phones paired. */
export function PhoneSection() {
  const heading = useId();
  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.phone")}>
        {t("phoneSection.lead")}
      </SectionHead>
      <PhoneSettings />
    </section>
  );
}
