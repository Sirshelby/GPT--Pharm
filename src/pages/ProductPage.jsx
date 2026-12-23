import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import AddToBasket from "../components/AddToBasket.jsx";
import Icon from "../components/Icon.jsx";
import { business } from "../content/site.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import { fetchProduct, formatPrice } from "../lib/catalogue.js";
import NotFoundPage from "./NotFoundPage.jsx";
import { ProductCard } from "./ProductsPage.jsx";
import "./ProductsPage.css";
import "./ProductPage.css";

// "tablet" becomes "Tablet"; "other" says nothing useful, so it's left off
const formLabel = (form) => (form && form !== "other" ? form[0].toUpperCase() + form.slice(1) : null);

export default function ProductPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    fetchProduct(slug)
      .then((data) => !cancelled && setState(data ? { status: "ready", ...data } : { status: "missing" }))
      .catch((error) => {
        console.error("Couldn't load the product:", error);
        if (!cancelled) setState({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const product = state.product;
  usePageTitle(
    product ? `${product.name} | GPT Pharm & Meds, Abuja` : "Products | GPT Pharm & Meds, Abuja",
    product?.description ?? `See what ${business.name} has on its shelves in Abuja.`
  );

  if (state.status === "missing") return <NotFoundPage />;

  return (
    <section className="section product-page" aria-label="Product">
      <div className="container">
        <p className="product-page__back">
          <Link to={product?.category ? `/products?category=${product.category.slug}` : "/products"} className="text-link">
            ← {product?.category ? product.category.name : "All products"}
          </Link>
        </p>

        {state.status === "loading" && <p aria-busy="true">Loading…</p>}
        {state.status === "failed" && (
          <div className="catalogue__message" role="alert">
            <h2>We couldn't load this product</h2>
            <p>Check your connection and refresh the page.</p>
          </div>
        )}
        {state.status === "ready" && <ProductDetails product={product} />}

        {state.related?.length > 0 && (
          <div className="product-page__related">
            <h2>{product.category ? `More from ${product.category.name.toLowerCase()}` : "More from the same shelf"}</h2>
            <ul className="products-grid">
              {state.related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function ProductDetails({ product }) {
  const price = formatPrice(product.price);
  const askLink = `/contact?${new URLSearchParams({ product: product.slug, name: product.name })}`;
  const facts = [
    ["Generic name", product.generic_name],
    ["Brand", product.brand_name],
    ["Active ingredient", product.active_ingredient !== product.generic_name ? product.active_ingredient : null],
    ["Strength", product.strength],
    ["Form", formLabel(product.dosage_form)],
    ["Pack size", product.pack_size],
    ["Made by", product.manufacturer],
    ["NAFDAC number", product.nafdac_number],
    ["Storage", product.storage_conditions],
  ].filter(([, value]) => value);

  return (
    <article className="product-page__main">
      <StructuredData product={product} />
      <div className="product-page__image">
        {product.imageUrl ? (
          <img src={product.imageUrl} alt={product.name} width="600" height="450" />
        ) : (
          <Icon name="leaf" size={56} />
        )}
      </div>

      <div className="product-page__info">
        <h1>{product.name}</h1>
        {product.description && <p className="product-page__description">{product.description}</p>}

        <div className="product-page__buy">
          <p className="product-page__price">{price ?? "Ask for price"}</p>
          <p className={`product__stock${product.in_stock ? "" : " product__stock--out"}`}>
            {product.in_stock ? "In stock" : "Out of stock just now"}
          </p>
        </div>

        {product.classification === "pharmacy_only" && (
          <p className="product-page__note">
            <Icon name="chat" size={20} />
            <span>
              A pharmacy medicine. Our pharmacist will have a quick word with you before you buy it, to make
              sure it's right for you.
            </span>
          </p>
        )}

        <AddToBasket product={product} />

        <div className="product-page__actions">
          <Link to={askLink} className="btn btn--primary">
            Ask about this
          </Link>
          <Link to="/visit" className="btn btn--quiet">
            Find us
          </Link>
        </div>

        {facts.length > 0 && (
          <dl className="product-page__facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {product.safety_notes && (
          <div className="product-page__safety">
            <h2>Before you take it</h2>
            <p>{product.safety_notes}</p>
          </div>
        )}

        <p className="product-page__fineprint">
          Prices and stock can change during the day. Read the leaflet in the pack, and ask our pharmacist if
          you're unsure whether something is right for you.
        </p>
      </div>
    </article>
  );
}

// Lets search engines show the price and whether it's in stock
function StructuredData({ product }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description ?? undefined,
    image: product.imageUrl ?? undefined,
    brand: product.brand_name ? { "@type": "Brand", name: product.brand_name } : undefined,
    offers:
      product.price == null
        ? undefined
        : {
            "@type": "Offer",
            price: Number(product.price).toFixed(2),
            priceCurrency: "NGN",
            availability: `https://schema.org/${product.in_stock ? "InStock" : "OutOfStock"}`,
          },
  };
  return <script type="application/ld+json">{JSON.stringify(data)}</script>;
}
