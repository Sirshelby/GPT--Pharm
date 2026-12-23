import { useState } from "react";
import { Link } from "react-router";

import { canOrder, useBasket, useOrdersOpen } from "../lib/basket.js";

// Shows nothing until the shop takes orders online, and nothing for
// products that need a pharmacist or aren't in stock.
export default function AddToBasket({ product, className = "" }) {
  const open = useOrdersOpen();
  const basket = useBasket();
  const [added, setAdded] = useState(false);

  if (!open || !canOrder(product)) return null;

  const inBasket = basket.lines.find((line) => line.id === product.id);

  return (
    <div className={`add-to-basket ${className}`}>
      <button
        type="button"
        className="btn btn--primary"
        onClick={() => {
          basket.add(product);
          setAdded(true);
        }}
      >
        Add to basket
      </button>
      {added && inBasket && (
        <p role="status" className="add-to-basket__note">
          {inBasket.quantity} in your <Link to="/basket" className="text-link">basket</Link>
        </p>
      )}
    </div>
  );
}
