import { useEffect, useState } from "react";
import { Link } from "react-router";

import { useCustomer } from "../account/useCustomer.js";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { ChoiceCards, FormAlert, TextArea } from "../components/Fields.jsx";
import { usePageTitle } from "../hooks/usePageTitle.js";
import { basketTotal, MAX_QUANTITY, useBasket, useOrdersOpen } from "../lib/basket.js";
import { formatPrice } from "../lib/catalogue.js";
import { customerClient, friendlyError } from "../lib/supabase.js";
import "./AccountPage.css";
import "./BasketPage.css";

const FULFILMENT = [
  { value: "pickup", label: "Collect from the shop", description: "We'll tell you when it's ready." },
  { value: "delivery", label: "Deliver to me", description: "To one of your saved addresses." },
];

export default function BasketPage() {
  usePageTitle("Your basket | GPT Pharm & Meds", "Check your basket and place your order.");
  const basket = useBasket();
  const open = useOrdersOpen();
  const [placed, setPlaced] = useState(null);

  if (placed) {
    return (
      <>
        <PageHeader title="Order placed" />
        <section className="section" aria-label="Order placed">
          <div className="account container">
            <div className="form-done account-card" role="status">
              <span className="form-done__tick">
                <Icon name="check" size={28} />
              </span>
              <h2>Thank you. Your order is {placed}.</h2>
              <p>
                We'll call to confirm it shortly. You pay when you collect it or when it's delivered, by cash, card
                or transfer. You can follow it in <Link to="/account" className="text-link">your account</Link>.
              </p>
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Your basket" />
      <section className="section" aria-label="Basket">
        <div className="account container basket">
          {basket.lines.length === 0 ? (
            <div className="account-card">
              <p>Your basket is empty.</p>
              <Link to="/products" className="btn btn--primary">
                Browse products
              </Link>
            </div>
          ) : (
            <>
              <BasketLines basket={basket} />
              {open ? (
                <Checkout basket={basket} onPlaced={setPlaced} />
              ) : (
                <div className="account-card">
                  <p>
                    We're not taking orders online just yet. Call or visit us, or{" "}
                    <Link to="/contact" className="text-link">
                      send us a message
                    </Link>{" "}
                    with what you need.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}

function BasketLines({ basket }) {
  return (
    <div className="account-card basket__lines">
      <ul>
        {basket.lines.map((line) => (
          <li key={line.id} className="basket__line">
            <Link to={`/products/${line.slug}`} className="basket__name">
              {line.name}
            </Link>
            <span className="basket__qty">
              <button
                type="button"
                aria-label={`One less ${line.name}`}
                onClick={() => basket.setQuantity(line.id, line.quantity - 1)}
              >
                −
              </button>
              <span aria-live="polite">{line.quantity}</span>
              <button
                type="button"
                aria-label={`One more ${line.name}`}
                disabled={line.quantity >= MAX_QUANTITY}
                onClick={() => basket.setQuantity(line.id, line.quantity + 1)}
              >
                +
              </button>
            </span>
            <span className="basket__price">{formatPrice(line.price * line.quantity)}</span>
          </li>
        ))}
      </ul>
      <p className="basket__total">
        <span>Total</span>
        <strong>{formatPrice(basketTotal(basket.lines))}</strong>
      </p>
      <p className="account-fineprint">
        Prices are checked again when you order. Any delivery charge is confirmed when we call you.
      </p>
    </div>
  );
}

function Checkout({ basket, onPlaced }) {
  const { loading, session, profile } = useCustomer();
  const [addresses, setAddresses] = useState([]);
  const [fulfilment, setFulfilment] = useState("pickup");
  const [addressId, setAddressId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!profile) return;
    customerClient
      .from("customer_addresses")
      .select("id, label, address, is_default")
      .order("is_default", { ascending: false })
      .then(({ data }) => {
        setAddresses(data ?? []);
        setAddressId((current) => current || data?.[0]?.id || "");
      });
  }, [profile]);

  if (loading) return <p aria-busy="true">Loading…</p>;
  if (!session || !profile) {
    return (
      <div className="account-card">
        <h2 className="account-heading">Log in to order</h2>
        <p className="account-muted">Your basket will still be here when you come back.</p>
        <Link to="/account?next=/basket" className="btn btn--primary">
          Log in or sign up
        </Link>
      </div>
    );
  }

  async function placeOrder(event) {
    event.preventDefault();
    if (busy) return;
    if (fulfilment === "delivery" && !addressId) return setProblem("Choose an address for delivery.");
    setBusy(true);
    setProblem("");
    const { data, error } = await customerClient.rpc("place_order", {
      items: basket.lines.map((line) => ({ product_id: line.id, quantity: line.quantity })),
      fulfilment,
      address_id: fulfilment === "delivery" ? addressId : null,
      notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) {
      console.error("Couldn't place the order:", error);
      setProblem(
        error.code === "PT409" || error.code === "PT403"
          ? error.message
          : friendlyError(error, "We couldn't place your order just now. Please try again.")
      );
      return;
    }
    basket.clear();
    onPlaced(data);
  }

  return (
    <form className="account-card form" onSubmit={placeOrder} noValidate>
      <h2 className="account-heading">How would you like it?</h2>
      <ChoiceCards
        name="fulfilment"
        legend="Collection or delivery"
        value={fulfilment}
        onChange={setFulfilment}
        options={FULFILMENT}
      />

      {fulfilment === "delivery" &&
        (addresses.length === 0 ? (
          <p className="account-muted">
            Add a delivery address in <Link to="/account" className="text-link">your account</Link> first.
          </p>
        ) : (
          <fieldset className="basket__addresses">
            <legend className="field__label">Deliver to</legend>
            {addresses.map((address) => (
              <label key={address.id} className="check">
                <input
                  type="radio"
                  name="address"
                  value={address.id}
                  checked={addressId === address.id}
                  onChange={() => setAddressId(address.id)}
                />
                <span>
                  <strong>{address.label}</strong>, {address.address}
                </span>
              </label>
            ))}
          </fieldset>
        ))}

      <TextArea
        id="order-notes"
        label="Anything we should know?"
        optional
        rows={3}
        maxLength={500}
        hint="e.g. the best time to call. Please don't put health details here."
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />

      <p className="account-muted">
        We'll call {profile.phone} to confirm. You pay when you collect it or when it's delivered, by cash, card or
        transfer.
      </p>

      {problem && <FormAlert>{problem}</FormAlert>}

      <div className="account-actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Placing your order…" : "Place order"}
        </button>
      </div>
    </form>
  );
}
