"use client";

import { useId } from "react";
import type { Application } from "../lib/types";
import { requiredFor, parseAbvPct } from "../lib/requirements";
import { classTypesFor, fillsFor, abvRangeFor, COUNTRIES, BEER_FILLS } from "../lib/options";

// A select restricted to an authorized list, with an "Other…" escape that reveals
// a free-text box. The stored value is always the plain string — "Other" is
// inferred when the value isn't on the list (so loading a sample with an
// unlisted value still shows it, in the text box, with no data loss).
function SelectOrOther({
  id,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  value: string;
  options: string[];
  placeholder: string;
  onChange: (v: string) => void;
}) {
  const isOther = !!value && !options.includes(value);
  return (
    <>
      <select
        id={id}
        value={isOther ? "__other__" : value}
        onChange={(e) => onChange(e.target.value === "__other__" ? " " : e.target.value)}
      >
        <option value="">Select…</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value="__other__">Other…</option>
      </select>
      {(isOther || value === " ") && (
        <input
          type="text"
          className="other-input"
          placeholder={placeholder}
          value={value.trimStart()}
          onChange={(e) => onChange(e.target.value)}
          autoFocus
        />
      )}
    </>
  );
}

export default function ApplicationForm({
  value,
  onChange,
}: {
  value: Application;
  onChange: (v: Application) => void;
}) {
  const uid = useId();
  const set = (key: keyof Application, v: string | boolean) => onChange({ ...value, [key]: v });
  const bev = value.beverageType || "distilled_spirits";
  const required = new Set<string>(requiredFor(value) as string[]);
  const req = (k: keyof Application) => required.has(k) && <span className="req"> *</span>;

  const abvRange = abvRangeFor(bev);
  const abv = parseAbvPct(value.alcoholContent);
  const abvDigits = (value.alcoholContent || "").match(/\d+(?:\.\d+)?/)?.[0] ?? "";
  const abvInvalid = abv != null && (abv <= 0 || abv > 100);
  const abvAtypical = abv != null && !abvInvalid && (abv < abvRange.min || abv > abvRange.max);

  const fills = fillsFor(bev);

  function toggleImported(on: boolean) {
    // Clearing country when turning import off keeps the payload honest.
    onChange({ ...value, imported: on, ...(on ? {} : { countryOfOrigin: "" }) });
  }

  return (
    <div>
      <div className="fields-head">Claimed values</div>
      <p className="hint">
        What the applicant claimed on the application. The label is checked against these.{" "}
        <span className="req">*</span> required for a complete application; leave all blank to check
        TTB labeling requirements only.
      </p>

      <div className="field-row">
        <div className="field">
          <label htmlFor={`${uid}-bev`}>Beverage type</label>
          <select
            id={`${uid}-bev`}
            value={bev}
            onChange={(e) => set("beverageType", e.target.value)}
          >
            <option value="distilled_spirits">Distilled spirits</option>
            <option value="wine">Wine</option>
            <option value="beer">Beer / malt beverage</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${uid}-imported`}>Origin</label>
          <label className="toggle" htmlFor={`${uid}-imported`}>
            <input
              id={`${uid}-imported`}
              type="checkbox"
              checked={!!value.imported}
              onChange={(e) => toggleImported(e.target.checked)}
            />
            <span>Imported product</span>
          </label>
        </div>
      </div>

      <div className="field">
        <label htmlFor={`${uid}-brand`}>
          Brand name{req("brandName")}
        </label>
        <input
          id={`${uid}-brand`}
          type="text"
          placeholder="e.g. Old Tom"
          value={value.brandName || ""}
          aria-required={required.has("brandName") || undefined}
          onChange={(e) => set("brandName", e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor={`${uid}-class`}>
          Class / type{req("classType")}
        </label>
        <SelectOrOther
          id={`${uid}-class`}
          value={value.classType || ""}
          options={classTypesFor(bev)}
          placeholder="Enter the class/type as printed"
          onChange={(v) => set("classType", v)}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor={`${uid}-abv`}>
            Alcohol content{req("alcoholContent")}
          </label>
          <div className={`suffixed${abvInvalid ? " has-error" : ""}`}>
            <input
              id={`${uid}-abv`}
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step={0.1}
              placeholder="e.g. 40"
              value={abvDigits}
              aria-required={required.has("alcoholContent") || undefined}
              aria-invalid={abvInvalid || undefined}
              aria-describedby={abvInvalid ? `${uid}-abv-err` : abvAtypical ? `${uid}-abv-note` : undefined}
              onChange={(e) => set("alcoholContent", e.target.value === "" ? "" : `${e.target.value}%`)}
            />
            <span className="suffix">% Alc./Vol.</span>
          </div>
          {abvInvalid && (
            <p className="field-err" id={`${uid}-abv-err`}>
              Enter a percentage between 0 and 100.
            </p>
          )}
          {abvAtypical && (
            <p className="field-note" id={`${uid}-abv-note`}>
              Unusual for {bev === "distilled_spirits" ? "spirits" : bev} ({abvRange.typical}) — double-check.
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor={`${uid}-net`}>
            Net contents{req("netContents")}
          </label>
          {fills ? (
            <SelectOrOther
              id={`${uid}-net`}
              value={value.netContents || ""}
              options={fills}
              placeholder="e.g. 720 mL"
              onChange={(v) => set("netContents", v)}
            />
          ) : (
            <>
              <input
                id={`${uid}-net`}
                type="text"
                placeholder="e.g. 12 FL OZ"
                value={value.netContents || ""}
                onChange={(e) => set("netContents", e.target.value)}
                list={`${uid}-net-dl`}
                autoComplete="off"
              />
              <datalist id={`${uid}-net-dl`}>
                {BEER_FILLS.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </>
          )}
          {fills && <p className="field-note">Authorized standards of fill.</p>}
        </div>
      </div>

      <div className="field">
        <label htmlFor={`${uid}-producer`}>
          {value.imported ? "Importer (U.S. responsible party)" : "Bottler / producer"}
          {req("producerName")}
        </label>
        <input
          id={`${uid}-producer`}
          type="text"
          placeholder={value.imported ? "e.g. Park Street Imports" : "e.g. Old Tom Distillery"}
          value={value.producerName || ""}
          aria-required={required.has("producerName") || undefined}
          onChange={(e) => set("producerName", e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor={`${uid}-producer-addr`}>
          {value.imported ? "Importer address" : "Bottler / producer address"}
        </label>
        <input
          id={`${uid}-producer-addr`}
          type="text"
          placeholder="e.g. Bardstown, KY"
          value={value.producerAddress || ""}
          onChange={(e) => set("producerAddress", e.target.value)}
        />
        <p className="field-note">Optional — cross-checked against the address on the label when provided.</p>
      </div>

      {value.imported && (
        <div className="field">
          <label htmlFor={`${uid}-country`}>
            Country of origin{req("countryOfOrigin")}
          </label>
          <input
            id={`${uid}-country`}
            type="text"
            placeholder="Start typing — e.g. Mexico"
            value={value.countryOfOrigin || ""}
            aria-required={required.has("countryOfOrigin") || undefined}
            onChange={(e) => set("countryOfOrigin", e.target.value)}
            list={`${uid}-country-dl`}
            autoComplete="off"
          />
          <datalist id={`${uid}-country-dl`}>
            {COUNTRIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <p className="field-note">Type to search the full country list.</p>
        </div>
      )}
    </div>
  );
}
