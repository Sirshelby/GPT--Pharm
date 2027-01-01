import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { supabase } from "../lib/supabase.js";
import { ConfirmButton, LoadError } from "./bits.jsx";
import { CLASSIFICATIONS, DOSAGE_FORMS } from "./inventory.js";
import { packProblems, packRow, plural, UNIT_NAMES } from "./packs.js";
import { slugify } from "./slugify.js";

const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const BLANK = {
  name: "",
  category_id: "",
  pack_size: "",
  description: "",
  price: "",
  classification: "otc",
  in_stock: true,
  is_published: false,
  is_archived: false,
  image_path: null,
  generic_name: "",
  brand_name: "",
  active_ingredient: "",
  strength: "",
  dosage_form: "",
  manufacturer: "",
  nafdac_number: "",
  storage_conditions: "",
  safety_notes: "",
  sku: "",
  barcode: "",
  reorder_level: "0",
  vatable: false,
  units_per_pack: "1",
  unit_name: "",
  unit_price: "",
  strip_size: "",
  strip_price: "",
};

// Optional text fields: blank in the form, null in the database
const TEXT_FIELDS = [
  "generic_name", "brand_name", "active_ingredient", "strength", "dosage_form", "manufacturer",
  "nafdac_number", "storage_conditions", "safety_notes", "sku", "barcode",
];

const isPrescriptionOnly = (classification) => classification === "pom" || classification === "controlled";

const imageUrl = (path) =>
  path ? `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/product-images/${encodeURI(path)}` : null;

export default function ProductEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const [loadState, setLoadState] = useState(isNew ? "ready" : "loading");
  const [categories, setCategories] = useState([]);
  const [product, setProduct] = useState(BLANK);
  const [original, setOriginal] = useState(null);
  const [image, setImage] = useState(null); // a newly chosen File
  const [preview, setPreview] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  // Once stock is counted in batches, the in-stock switch follows the count
  const [tracked, setTracked] = useState(false);

  useEffect(() => {
    supabase
      .from("product_categories")
      .select("id, name")
      .order("sort_order")
      .then(({ data }) => setCategories(data ?? []));
  }, []);

  useEffect(() => {
    if (isNew) return;
    supabase
      .from("products")
      .select("*")
      .eq("id", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) {
          setLoadState(error ? "failed" : "missing");
          return;
        }
        const loaded = {
          ...data,
          category_id: data.category_id ?? "",
          pack_size: data.pack_size ?? "",
          description: data.description ?? "",
          price: data.price ?? "",
          reorder_level: String(data.reorder_level ?? 0),
          units_per_pack: String(data.units_per_pack ?? 1),
          unit_price: data.unit_price ?? "",
          strip_size: String(data.strip_size ?? ""),
          strip_price: data.strip_price ?? "",
          unit_name: data.unit_name ?? "",
          ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, data[field] ?? ""])),
        };
        setProduct(loaded);
        setOriginal(loaded);
        setLoadState("ready");
      });
    supabase
      .from("product_stock")
      .select("is_tracked")
      .eq("product_id", id)
      .maybeSingle()
      .then(({ data }) => setTracked(Boolean(data?.is_tracked)));
  }, [id, isNew]);

  useEffect(() => {
    if (!image) return setPreview(null);
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  useEffect(() => {
    document.title = `${isNew ? "Add product" : "Edit product"} | Staff`;
  }, [isNew]);

  const set = (name, value) => {
    setProduct((current) => {
      const next = { ...current, [name]: value };
      // Prescription-only medicines can't go on the website, nor can archived products
      if (name === "classification" && isPrescriptionOnly(value)) next.is_published = false;
      if (name === "is_archived" && value) next.is_published = false;
      return next;
    });
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  function chooseImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!IMAGE_TYPES[file.type]) {
      setErrors((e) => ({ ...e, image: "Use a JPG, PNG or WebP image." }));
      event.target.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((e) => ({ ...e, image: "That image is over 2 MB. Try a smaller one." }));
      event.target.value = "";
      return;
    }
    setErrors((e) => ({ ...e, image: undefined }));
    setImage(file);
  }

  function validate() {
    const problems = {};
    const name = product.name.trim();
    if (name.length < 2) problems.name = "Give the product a name.";
    else if (name.length > 120) problems.name = "Keep the name under 120 characters.";
    if (product.price !== "" && (Number.isNaN(Number(product.price)) || Number(product.price) < 0))
      problems.price = "Enter a price in naira, or leave it empty.";
    if (product.description.length > 2000) problems.description = "Keep this under 2,000 characters.";
    if (product.pack_size.length > 60) problems.pack_size = "Keep this under 60 characters.";
    const barcode = product.barcode.trim();
    if (barcode && !/^([0-9]{8}|[0-9]{12,14})$/.test(barcode))
      problems.barcode = "A barcode is 8, 12, 13 or 14 digits. Scan it or leave it empty.";
    if (!/^\d+$/.test(product.reorder_level)) problems.reorder_level = "Enter a whole number, or 0 for no warning.";
    Object.assign(problems, packProblems(product));
    setErrors(problems);
    return Object.keys(problems).length === 0;
  }

  async function save(event) {
    event.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setProblem("");

    const row = {
      name: product.name.trim(),
      category_id: product.category_id || null,
      pack_size: product.pack_size.trim() || null,
      description: product.description.trim() || null,
      price: product.price === "" ? null : Number(product.price),
      classification: product.classification,
      is_archived: product.is_archived,
      is_published: isPrescriptionOnly(product.classification) || product.is_archived ? false : product.is_published,
      reorder_level: Number(product.reorder_level),
      vatable: product.vatable,
      ...packRow(product),
      ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, product[field].trim() || null])),
    };
    if (!tracked) row.in_stock = product.in_stock;

    try {
      if (image) {
        const path = `${slugify(row.name) || "product"}-${Date.now()}.${IMAGE_TYPES[image.type]}`;
        const { error } = await supabase.storage
          .from("product-images")
          .upload(path, image, { contentType: image.type, cacheControl: "31536000" });
        if (error) throw error;
        row.image_path = path;
      } else if (product.image_path === null && original?.image_path) {
        row.image_path = null; // photo removed
      }

      let savedId = id;
      if (isNew) {
        row.slug = slugify(row.name) || `product-${Date.now()}`;
        let result = await supabase.from("products").insert(row).select("id").single();
        // Two products with the same name: make the second address unique
        if (result.error?.code === "23505") {
          row.slug = `${row.slug.slice(0, 74)}-${Math.random().toString(36).slice(2, 6)}`;
          result = await supabase.from("products").insert(row).select("id").single();
        }
        if (result.error) throw result.error;
        savedId = result.data.id;
      } else {
        const { error } = await supabase.from("products").update(row).eq("id", id);
        if (error) throw error;
      }

      // Tidy up the old photo once the new one is safely saved
      if (original?.image_path && row.image_path !== undefined && row.image_path !== original.image_path) {
        await supabase.storage.from("product-images").remove([original.image_path]);
      }

      navigate("/staff/products", { replace: true, state: { saved: savedId } });
    } catch (error) {
      console.error(error);
      setProblem(
        error.code === "23505"
          ? "Another product already has that barcode or SKU."
          : error.code?.startsWith("PT")
            ? error.message
            : "Couldn't save the product. Check your connection and try again."
      );
      setSaving(false);
    }
  }

  async function remove() {
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) {
      setProblem(
        error.code === "23001" || error.code === "23503"
          ? "This product has stock history, so it can't be deleted. Archive it instead."
          : "Couldn't delete it. Try again."
      );
      return;
    }
    if (original?.image_path) await supabase.storage.from("product-images").remove([original.image_path]);
    navigate("/staff/products", { replace: true });
  }

  if (loadState === "loading") return <p className="staff-muted">Loading…</p>;
  if (loadState === "failed") return <LoadError onRetry={() => window.location.reload()} />;
  if (loadState === "missing")
    return (
      <div className="staff-empty">
        <p>That product doesn't exist, or it's been deleted.</p>
        <Link to="/staff/products" className="staff-btn">
          Back to products
        </Link>
      </div>
    );

  const shownImage = preview ?? imageUrl(product.image_path);

  return (
    <>
      <p className="staff-back">
        <Link to="/staff/products">← All products</Link>
      </p>
      <div className="staff-head">
        <h1>{isNew ? "Add a product" : product.name || "Edit product"}</h1>
      </div>

      <form className="detail" onSubmit={save} noValidate>
        <div className="detail__main">
          <section className="panel staff-form">
            <Field label="Name" error={errors.name}>
              <input value={product.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <div className="staff-form__row">
              <Field label="Category">
                <select value={product.category_id} onChange={(e) => set("category_id", e.target.value)}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Pack size" hint="e.g. Pack of 16" error={errors.pack_size}>
                <input value={product.pack_size} maxLength={60} onChange={(e) => set("pack_size", e.target.value)} />
              </Field>
            </div>
            <Field label="Price of a pack in naira" hint="Leave empty to show “Ask for price”." error={errors.price}>
              <input
                inputMode="decimal"
                value={product.price}
                onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="e.g. 1500"
              />
            </Field>
            <Check checked={product.vatable} onChange={(v) => set("vatable", v)}>
              VAT applies (most medicines are exempt; cosmetics and toiletries usually aren't)
            </Check>
            <Field label="Description" hint="A sentence or two about what it's for." error={errors.description}>
              <textarea
                rows={4}
                maxLength={2000}
                value={product.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>
          </section>

          <PackContents product={product} errors={errors} set={set} />

          <section className="panel staff-form">
            <h2>Medicine details</h2>
            <p className="staff-muted">Leave these empty for things that aren't medicines.</p>
            <div className="staff-form__row">
              <Field label="Generic name">
                <input value={product.generic_name} maxLength={120} onChange={(e) => set("generic_name", e.target.value)} />
              </Field>
              <Field label="Brand name">
                <input value={product.brand_name} maxLength={120} onChange={(e) => set("brand_name", e.target.value)} />
              </Field>
            </div>
            <Field label="Active ingredients" hint="e.g. Amoxicillin trihydrate">
              <input value={product.active_ingredient} maxLength={200} onChange={(e) => set("active_ingredient", e.target.value)} />
            </Field>
            <div className="staff-form__row">
              <Field label="Strength" hint="e.g. 500mg or 5mg/5ml">
                <input value={product.strength} maxLength={60} onChange={(e) => set("strength", e.target.value)} />
              </Field>
              <Field label="Form">
                <select value={product.dosage_form} onChange={(e) => set("dosage_form", e.target.value)}>
                  <option value="">Not set</option>
                  {DOSAGE_FORMS.map((form) => (
                    <option key={form} value={form}>
                      {form.charAt(0).toUpperCase() + form.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="staff-form__row">
              <Field label="Manufacturer">
                <input value={product.manufacturer} maxLength={120} onChange={(e) => set("manufacturer", e.target.value)} />
              </Field>
              <Field label="NAFDAC number" hint="e.g. A4-1234">
                <input value={product.nafdac_number} maxLength={30} onChange={(e) => set("nafdac_number", e.target.value)} />
              </Field>
            </div>
            <Field label="Storage" hint="e.g. Store below 25°C, or Refrigerate at 2–8°C">
              <input value={product.storage_conditions} maxLength={300} onChange={(e) => set("storage_conditions", e.target.value)} />
            </Field>
            <Field label="Safety notes" hint="Contraindications and warnings, for staff. Not shown on the website.">
              <textarea rows={3} maxLength={2000} value={product.safety_notes} onChange={(e) => set("safety_notes", e.target.value)} />
            </Field>
          </section>

          <section className="panel staff-form">
            <h2>Stock control</h2>
            <div className="staff-form__row">
              <Field label="Barcode" hint="Scan the pack, or type the digits" error={errors.barcode}>
                <input inputMode="numeric" value={product.barcode} maxLength={14} onChange={(e) => set("barcode", e.target.value.replace(/\D/g, ""))} />
              </Field>
              <Field label="SKU" hint="Your own code, if you use one">
                <input value={product.sku} maxLength={40} onChange={(e) => set("sku", e.target.value)} />
              </Field>
            </div>
            <Field label="Reorder level" hint="Flag as low stock at or below this many packs" error={errors.reorder_level}>
              <input inputMode="numeric" value={product.reorder_level} onChange={(e) => set("reorder_level", e.target.value.replace(/\D/g, ""))} />
            </Field>
            {!isNew && (
              <Link to={`/staff/inventory/${id}`} className="staff-link">
                See batches and stock history →
              </Link>
            )}
          </section>
        </div>

        <aside className="detail__side">
          <section className="panel staff-form">
            <h2>Photo</h2>
            <div className="product-photo">
              {shownImage ? <img src={shownImage} alt="" /> : <span className="staff-muted">No photo yet</span>}
            </div>
            <label className="staff-btn staff-file">
              {shownImage ? "Choose a different photo" : "Add a photo"}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} />
            </label>
            {shownImage && (
              <button
                type="button"
                className="staff-link"
                onClick={() => {
                  setImage(null);
                  set("image_path", null);
                }}
              >
                Remove photo
              </button>
            )}
            {errors.image && <p className="staff-error">{errors.image}</p>}
            <p className="staff-muted">JPG, PNG or WebP, up to 2 MB. A plain background works best.</p>
          </section>

          <section className="panel staff-form">
            <h2>Availability</h2>
            <Field label="Classification">
              <select value={product.classification} onChange={(e) => set("classification", e.target.value)}>
                {CLASSIFICATIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Check checked={product.in_stock} disabled={tracked} onChange={(v) => set("in_stock", v)}>
              In stock
            </Check>
            {tracked && <p className="staff-muted">Set automatically from the stock count.</p>}
            <Check
              checked={product.is_published}
              disabled={isPrescriptionOnly(product.classification) || product.is_archived}
              onChange={(v) => set("is_published", v)}
            >
              Show on the website
            </Check>
            {!isNew && (
              <Check checked={product.is_archived} onChange={(v) => set("is_archived", v)}>
                Archived (no longer stocked)
              </Check>
            )}
            {isPrescriptionOnly(product.classification) && (
              <p className="staff-muted">
                Nigerian rules don't allow prescription-only medicines to be advertised to the public, so these
                stay off the website. Customers can still order them through the prescriptions page.
              </p>
            )}
          </section>

          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--primary" disabled={saving}>
              {saving ? "Saving…" : isNew ? "Add product" : "Save changes"}
            </button>
            <Link to="/staff/products" className="staff-btn">
              Cancel
            </Link>
          </div>
          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}

          {!isNew && (
            <section className="panel panel--danger">
              <h2>Delete</h2>
              <p className="staff-muted">
                To hide it for a while, switch off “Show on the website”. If you've stopped stocking it, archive it: products
                with stock history can't be deleted.
              </p>
              <ConfirmButton onConfirm={remove}>Delete this product</ConfirmButton>
            </section>
          )}
        </aside>
      </form>
    </>
  );
}

// How many tablets are in a pack, and what strips and singles cost
function PackContents({ product, errors, set }) {
  const size = Number(product.units_per_pack);
  const unit = product.unit_name || "tablet";
  const money = (name) => (event) => set(name, event.target.value.replace(/[^\d.]/g, ""));
  const whole = (name) => (event) => set(name, event.target.value.replace(/\D/g, ""));

  return (
    <section className="panel staff-form">
      <h2>What's in a pack</h2>
      <p className="staff-muted">
        For tablets, capsules and sachets, so the till and prescriptions charge the right amount. Leave it at 1 for a
        bottle, tube or anything else that's never split.
      </p>
      <div className="staff-form__row">
        <Field label="Number in a pack" error={errors.units_per_pack}>
          <input
            inputMode="numeric"
            value={product.units_per_pack}
            maxLength={5}
            onChange={(event) => {
              whole("units_per_pack")(event);
              if (!product.unit_name) set("unit_name", UNIT_NAMES.includes(product.dosage_form) ? product.dosage_form : "tablet");
            }}
          />
        </Field>
        {size > 1 && (
          <Field label="Each one is a">
            <select value={unit} onChange={(event) => set("unit_name", event.target.value)}>
              {UNIT_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name.charAt(0).toUpperCase() + name.slice(1)}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {size > 1 && (
        <>
          <Field label={`Price of one ${unit} in naira`} hint="Leave empty if you only sell whole packs or strips" error={errors.unit_price}>
            <input inputMode="decimal" value={product.unit_price} onChange={money("unit_price")} placeholder="e.g. 150" />
          </Field>
          <div className="staff-form__row">
            <Field label={`${plural(unit, 2).charAt(0).toUpperCase()}${plural(unit, 2).slice(1)} in a strip`} hint="Leave empty if you don't sell strips" error={errors.strip_size}>
              <input inputMode="numeric" value={product.strip_size} maxLength={4} onChange={whole("strip_size")} placeholder="e.g. 10" />
            </Field>
            <Field label="Price of a strip in naira" hint="For one whole strip" error={errors.strip_price}>
              <input inputMode="decimal" value={product.strip_price} onChange={money("strip_price")} placeholder="e.g. 1200" />
            </Field>
          </div>
        </>
      )}
    </section>
  );
}

function Field({ label, hint, error, children }) {
  return (
    <label className={`staff-field${error ? " is-invalid" : ""}`}>
      <span>{label}</span>
      {hint && <small>{hint}</small>}
      {children}
      {error && <em className="staff-error">{error}</em>}
    </label>
  );
}

function Check({ checked, disabled, onChange, children }) {
  return (
    <label className={`staff-check${disabled ? " is-disabled" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
