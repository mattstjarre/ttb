"use client";

import type { Application } from "../lib/types";
import { requiredFor } from "../lib/requirements";
import { optionsFor } from "../lib/options";

const FIELDS: Array<{ key: keyof Application; label: string; placeholder: string }> = [
  { key: "brandName", label: "Brand name", placeholder: "e.g. Old Tom Distillery" },
  { key: "classType", label: "Class / type", placeholder: "e.g. Kentucky Straight Bourbon Whiskey" },
  { key: "alcoholContent", label: "Alcohol content", placeholder: "e.g. 45% Alc./Vol. (90 Proof)" },
  { key: "netContents", label: "Net contents", placeholder: "e.g. 750 mL" },
  { key: "producerName", label: "Bottler / producer", placeholder: "e.g. Old Tom Distillery" },
  { key: "countryOfOrigin", label: "Country of origin", placeholder: "e.g. France (imports only)" },
];

export default function ApplicationForm({
  value,
  onChange,
}: {
  value: Application;
  onChange: (v: Application) => void;
}) {
  const set = (key: keyof Application, v: string) => onChange({ ...value, [key]: v });
  const required = new Set<string>(requiredFor(value.beverageType));

  return (
    <div>
      <div className="fields-head">Claimed values</div>
      <p className="hint">
        What the applicant claimed on the application. The label is checked against these.{" "}
        <span className="req">*</span> required for a complete application; leave all blank to check
        TTB labeling requirements only.
      </p>

      <div className="field">
        <label htmlFor="bevType">Beverage type</label>
        <select
          id="bevType"
          value={value.beverageType || "distilled_spirits"}
          onChange={(e) => set("beverageType", e.target.value)}
        >
          <option value="distilled_spirits">Distilled spirits</option>
          <option value="wine">Wine</option>
          <option value="beer">Beer / malt beverage</option>
        </select>
      </div>

      {FIELDS.map((f) => {
        const opts = optionsFor(f.key, value.beverageType);
        const listId = opts ? `dl-${f.key}` : undefined;
        return (
          <div className="field" key={f.key}>
            <label htmlFor={f.key}>
              {f.label}
              {required.has(f.key) && <span className="req"> *</span>}
            </label>
            <input
              id={f.key}
              type="text"
              placeholder={f.placeholder}
              value={(value[f.key] as string) || ""}
              onChange={(e) => set(f.key, e.target.value)}
              list={listId}
              autoComplete="off"
            />
            {opts && (
              <datalist id={listId}>
                {opts.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            )}
          </div>
        );
      })}
    </div>
  );
}
