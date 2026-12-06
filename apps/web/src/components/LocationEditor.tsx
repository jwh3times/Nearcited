import {
  formatPhone,
  type Location,
  type LocationFormValues,
  LocationInputSchema,
  WHAT_WE_DO_MAX,
} from "@nearcited/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useId, useMemo, useState } from "react";
import { api } from "../lib/api";
import { useFormErrors } from "../lib/form";
import { locationFormValues, timeZoneNames } from "../lib/location";
import { ErrorNote } from "./ErrorNote";
import { Field, LongField } from "./Field";

type TextField = keyof LocationFormValues;

interface LocationEditorProps {
  location: Location;
  onSaved: () => void;
  /** True while the operator is reading a customer's account: shown, and nothing to save. */
  readOnly?: boolean;
}

/**
 * The form that changes a location's details. How often it is scanned is the plan's to say, so
 * there is nothing here to set it.
 */
export function LocationEditor({ location, onSaved, readOnly }: LocationEditorProps) {
  // The browser's time zone is offered only to a member who can save it, never to the operator.
  const [form, setForm] = useState<Required<LocationFormValues>>(() =>
    readOnly ? locationFormValues(location, null) : locationFormValues(location),
  );
  const save = useMutation({
    mutationFn: (values: LocationFormValues) => api.updateLocation(location.id, values),
    onSuccess: (saved) => {
      // The server tidies what it stores (trimmed text, an upper-case country), so show that. A
      // time zone saved blank stays blank: the browser's is offered only before the first save.
      setForm(locationFormValues(saved, null));
      onSaved();
    },
  });

  const form$ = useFormErrors(LocationInputSchema, form);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!readOnly && form$.check()) save.mutate(form);
  }
  const field = (name: TextField) => ({
    disabled: readOnly,
    value: form[name] ?? "",
    error: form$.error(name),
    onBlur: () => form$.touch(name),
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [name]: event.target.value })),
  });
  const phone = field("phone");
  const zones = useId();
  const zoneNames = useMemo(timeZoneNames, []);
  const zoneUnsaved = location.time_zone === null && form.time_zone !== "";

  return (
    <form
      onSubmit={submit}
      className="card set-card"
      aria-labelledby="set-details-title"
      noValidate
    >
      <div>
        <h2 id="set-details-title" className="set-title">
          Business details
        </h2>
        <p className="set-sub">Scans ask about the business by this name, in this city.</p>
      </div>
      <div className="set-fields">
        <Field label="Business name" required maxLength={120} {...field("name")} />
        <Field
          label="Category"
          maxLength={120}
          placeholder="Pizza restaurant"
          {...field("primary_category")}
        />
        <Field
          label="Website"
          inputMode="url"
          autoCapitalize="none"
          placeholder="joespizza.com"
          maxLength={200}
          {...field("website")}
        />
        <Field
          label="Phone"
          type="tel"
          autoComplete="tel"
          maxLength={40}
          {...phone}
          // Once the number is whole, it is set out the way it is written in this country.
          onBlur={() => {
            phone.onBlur();
            setForm((current) => ({
              ...current,
              phone: formatPhone(current.phone ?? "", (current.country_code ?? "").toUpperCase()),
            }));
          }}
        />
        <Field
          label="Street address"
          autoComplete="street-address"
          maxLength={200}
          {...field("address_line")}
        />
        <Field label="City" required maxLength={80} {...field("city")} />
        <Field label="State or region" maxLength={80} {...field("region")} />
        <Field
          label="Postal code"
          autoComplete="postal-code"
          maxLength={20}
          {...field("postal_code")}
        />
        <Field
          label="Country code"
          required
          maxLength={2}
          autoCapitalize="characters"
          hint="Two letters, like US. Phone and postal code are read for this country."
          {...field("country_code")}
        />
        <Field
          label="Google place ID"
          autoCapitalize="none"
          maxLength={200}
          {...field("google_place_id")}
        />
        <Field
          label="Time zone"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          placeholder="America/Chicago"
          list={zones}
          hint={
            zoneUnsaved
              ? "Filled in from this browser. Save to keep it."
              : "Where the business is, as a name like America/Chicago."
          }
          {...field("time_zone")}
        />
        <datalist id={zones}>
          {zoneNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <LongField
          label="What we do"
          maxLength={WHAT_WE_DO_MAX}
          placeholder="Wood-fired pizza and fresh pasta in downtown Raleigh, family-run since 1998."
          hint="A few sentences in your own words: what you do, who for, and what you are known for. Drafts are written from this and state nothing else about the business. Scans do not use it."
          {...field("what_we_do")}
        />
      </div>

      {!readOnly && (
        <div className="set-save">
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving" : "Save changes"}
          </button>
          {save.isSuccess && !save.isPending && (
            <p className="set-saved" role="status">
              Saved.
            </p>
          )}
        </div>
      )}
      <ErrorNote error={save.error} />
    </form>
  );
}
