import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import AddToBasket from "../components/AddToBasket.jsx";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { fetchCatalogue, formatPrice, matchesSearch, SORTS, sortProducts } from "../lib/catalogue.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import "../components/Fields.css";
import "./ProductsPage.css";

export default function ProductsPage() {
  usePageTitle(
    "Products | GPT Pharm & Meds, Abuja",
    "Everyday medicines, vitamins, mother and baby care, first aid and health devices at GPT Pharm & Meds in Abuja."
  );

  const [state, setState] = useState({ status: "loading", categories: [], products: [] });
  // The filters live here, and get copied into the URL so a filtered list
  // can be shared or bookmarked. (Driving them straight from the URL drops
  // changes when someone clicks and types quickly.)
  const [params, setParams] = useSearchParams();
  const [category, setCategory] = useState(params.get("category") ?? "");
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [sort, setSort] = useState(SORTS.some((s) => s.value === params.get("sort")) ? params.get("sort") : "name");
  const [inStockOnly, setInStockOnly] = useState(params.get("stock") === "in");

  useEffect(() => {
    const next = new URLSearchParams();
    if (category) next.set("category", category);
    if (search.trim()) next.set("q", search.trim());
    if (sort !== "name") next.set("sort", sort);
    if (inStockOnly) next.set("stock", "in");
    setParams(next, { replace: true });
  }, [category, search, sort, inStockOnly, setParams]);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogue()
      .then((data) => !cancelled && setState({ status: "ready", ...data }))
      .catch((error) => {
        console.error("Couldn't load products:", error);
        if (!cancelled) setState((current) => ({ ...current, status: "failed" }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Only offer categories that actually have something in them
  const categoriesInUse = useMemo(() => {
    const used = new Set(state.products.map((product) => product.category_id));
    return state.categories.filter((c) => used.has(c.id));
  }, [state]);

  const shown = useMemo(() => {
    const activeCategory = state.categories.find((c) => c.slug === category);
    const matching = state.products.filter((product) => {
      if (activeCategory && product.category_id !== activeCategory.id) return false;
      if (inStockOnly && !product.in_stock) return false;
      return matchesSearch(product, search);
    });
    return sortProducts(matching, sort);
  }, [state, category, search, sort, inStockOnly]);

  const categoryName = (id) => state.categories.find((c) => c.id === id)?.name;

  return (
    <>
      <PageHeader title="Products">
        <p>
          A selection of what's on our shelves. Stock and prices can change, so ask us before making
          a special trip. Prescription medicines aren't listed here:{" "}
          <Link to="/prescriptions" className="text-link">
            send us your prescription
          </Link>{" "}
          instead.
        </p>
      </PageHeader>

      <section className="section catalogue" aria-label="Product list">
        <div className="container">
          {state.status === "loading" && <LoadingGrid />}

          {state.status === "failed" && (
            <div className="catalogue__message" role="alert">
              <h2>We couldn't load the product list</h2>
              <p>Check your connection and refresh the page. If it keeps happening, call or message us.</p>
            </div>
          )}

          {state.status === "ready" && state.products.length === 0 && (
            <div className="catalogue__message">
              <h2>We're still stocking the shelves</h2>
              <p>
                Our product list will appear here soon. In the meantime,{" "}
                <Link to="/contact" className="text-link">
                  ask us
                </Link>{" "}
                whether we'll have what you need.
              </p>
            </div>
          )}

          {state.status === "ready" && state.products.length > 0 && (
            <>
              <div className="catalogue__filters">
                <div className="catalogue__search">
                  <label htmlFor="product-search" className="visually-hidden">
                    Search products
                  </label>
                  <input
                    id="product-search"
                    type="search"
                    placeholder="Search products"
                    className="field__input"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>

                <div className="catalogue__categories" role="group" aria-label="Filter by category">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={!category}
                    onClick={() => setCategory("")}
                  >
                    Everything
                  </button>
                  {categoriesInUse.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="chip"
                      aria-pressed={category === c.slug}
                      onClick={() => setCategory(c.slug)}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="catalogue__bar">
                <p className="catalogue__count" aria-live="polite">
                  {shown.length === 1 ? "1 product" : `${shown.length} products`}
                </p>
                <label className="check catalogue__stock">
                  <input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} />
                  <span>In stock only</span>
                </label>
                <label className="catalogue__sort">
                  <span>Sort by</span>
                  <select className="field__input field__input--select" value={sort} onChange={(event) => setSort(event.target.value)}>
                    {SORTS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {shown.length === 0 ? (
                <div className="catalogue__message">
                  <h2>Nothing matches that</h2>
                  <p>
                    Try a different word, or{" "}
                    <Link to="/contact" className="text-link">
                      ask us
                    </Link>
                    . We stock more than we list here.
                  </p>
                </div>
              ) : (
                <ul className="products-grid">
                  {shown.map((product) => (
                    <ProductCard key={product.id} product={product} categoryName={categoryName(product.category_id)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}

export function ProductCard({ product, categoryName }) {
  const price = formatPrice(product.price);
  const askLink = `/contact?${new URLSearchParams({ product: product.slug, name: product.name })}`;

  return (
    <li className="product">
      <div className="product__image">
        {product.imageUrl ? (
          <img src={product.imageUrl} alt="" loading="lazy" width="400" height="300" />
        ) : (
          <Icon name="leaf" size={36} />
        )}
      </div>
      <div className="product__body">
        {categoryName && <p className="product__category">{categoryName}</p>}
        <h2 className="product__name">
          <Link to={`/products/${product.slug}`} className="product__link">
            {product.name}
          </Link>
        </h2>
        {product.pack_size && <p className="product__pack">{product.pack_size}</p>}
        {product.description && <p className="product__description">{product.description}</p>}
      </div>
      <div className="product__foot">
        <p className="product__price">{price ?? "Ask for price"}</p>
        <p className={`product__stock${product.in_stock ? "" : " product__stock--out"}`}>
          {product.in_stock ? "In stock" : "Out of stock"}
        </p>
      </div>
      <AddToBasket product={product} className="product__basket" />
      <Link to={askLink} className="btn btn--quiet product__ask">
        Ask about this
      </Link>
    </li>
  );
}

function LoadingGrid() {
  return (
    <ul className="products-grid" aria-label="Loading products" aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="product product--loading">
          <div className="product__image" />
          <div className="product__body">
            <span className="skeleton skeleton--short" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        </li>
      ))}
    </ul>
  );
}
