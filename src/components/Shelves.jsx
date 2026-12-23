import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import "./Shelves.css";

// The product categories, as a way into /products from the home page.
// It waits until someone scrolls near it before loading anything, so the
// home page itself stays quick, and stays hidden until there are products.
export default function Shelves() {
  const ref = useRef(null);
  const [shelves, setShelves] = useState([]);

  useEffect(() => {
    const element = ref.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        import("../lib/catalogue.js")
          .then(({ fetchCatalogue }) => fetchCatalogue())
          .then(({ categories, products }) => {
            const counts = new Map();
            for (const product of products) counts.set(product.category_id, (counts.get(product.category_id) ?? 0) + 1);
            setShelves(categories.filter((c) => counts.has(c.id)).map((c) => ({ ...c, count: counts.get(c.id) })));
          })
          .catch((error) => console.error("Couldn't load the categories:", error));
      },
      { rootMargin: "400px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // An empty marker to watch until there's something to show
  if (shelves.length === 0) return <div ref={ref} />;

  return (
    <section className="section shelves" aria-labelledby="shelves-title">
      <div className="container">
        <div className="section-heading">
          <h2 id="shelves-title">On our shelves</h2>
          <p>Everyday medicines and health essentials. Have a look before you visit.</p>
        </div>
        <ul className="shelves__list">
          {shelves.map((shelf) => (
            <li key={shelf.id}>
              <Link to={`/products?category=${shelf.slug}`} className="shelf">
                <span className="shelf__name">{shelf.name}</span>
                <span className="shelf__count">{shelf.count === 1 ? "1 product" : `${shelf.count} products`}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link to="/products" className="btn btn--quiet section-more">
          See everything we stock
        </Link>
      </div>
    </section>
  );
}
