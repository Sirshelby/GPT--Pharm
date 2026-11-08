import { forwardRef } from "react";

import "./Fields.css";

// Labelled form fields with hints and errors wired up for screen readers.
// Every form on the site uses these, so they all look and behave the same.

function describedBy(id, hint, error) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
}

function FieldShell({ id, label, optional, hint, error, children }) {
  return (
    <div className={`field${error ? " field--invalid" : ""}`}>
      <label htmlFor={id} className="field__label">
        {label}
        {optional && <span className="field__optional"> (optional)</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="field__error">
          {error}
        </p>
      )}
    </div>
  );
}

export const TextField = forwardRef(function TextField(
  { id, label, optional, hint, error, ...inputProps },
  ref
) {
  return (
    <FieldShell id={id} label={label} optional={optional} hint={hint} error={error}>
      <input
        ref={ref}
        id={id}
        className="field__input"
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy(id, hint, error)}
        {...inputProps}
      />
    </FieldShell>
  );
});

export const TextArea = forwardRef(function TextArea(
  { id, label, optional, hint, error, rows = 4, ...inputProps },
  ref
) {
  return (
    <FieldShell id={id} label={label} optional={optional} hint={hint} error={error}>
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        className="field__input field__input--area"
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy(id, hint, error)}
        {...inputProps}
      />
    </FieldShell>
  );
});

export const SelectField = forwardRef(function SelectField(
  { id, label, optional, hint, error, options, ...selectProps },
  ref
) {
  return (
    <FieldShell id={id} label={label} optional={optional} hint={hint} error={error}>
      <select
        ref={ref}
        id={id}
        className="field__input field__input--select"
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy(id, hint, error)}
        {...selectProps}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
});

// A set of big, tappable radio cards, e.g. "Pickup" or "Delivery".
export function ChoiceCards({ name, legend, value, onChange, options, error }) {
  return (
    <fieldset className={`choices${error ? " field--invalid" : ""}`}>
      <legend className="field__label">{legend}</legend>
      <div className="choices__grid">
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="choice__body">
              <span className="choice__title">{option.label}</span>
              {option.description && <span className="choice__text">{option.description}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="field__error">{error}</p>}
    </fieldset>
  );
}

// Hidden from people and screen readers, irresistible to spam bots.
export function Honeypot({ value, onChange }) {
  return (
    <div className="honeypot" aria-hidden="true">
      <label htmlFor="website-field">Leave this empty</label>
      <input
        id="website-field"
        name="website"
        type="text"
        tabIndex={-1}
        autoComplete="off"
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

export function FormAlert({ children }) {
  return (
    <p role="alert" className="form-alert">
      {children}
    </p>
  );
}
