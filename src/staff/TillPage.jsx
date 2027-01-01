import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, LoadError, Modal } from "./bits.jsx";
import { optionFor, PACK_COLUMNS, sellingOptions, stockText } from "./packs.js";
import Receipt, { loadReceipt } from "./Receipt.jsx";
import { useStaff } from "./session.jsx";
import {
  addToBasket,
  basketTotals,
  changeDue,
  exactMatch,
  linePrice,
  PAYMENT_METHODS,
  piecesInBasket,
  searchProducts,
  setQuantity,
  setSoldAs,
  startingOption,
  tillBlock,
} from "./till.js";

const emptyPayment = { method: "cash", tendered: "", reference: "", discount: "", discountReason: "" };

export default function TillPage() {
  const { can } = useStaff();
  const isPharmacist = can("prescriptions.verify");
  const canDiscount = can("sales.discount");

  const [catalogue, setCatalogue] = useState({ status: "loading", products: [], stock: new Map(), vatRate: 0 });
  const [query, setQuery] = useState("");
  const [basket, setBasket] = useState([]);
  const [payment, setPayment] = useState(emptyPayment);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [receipt, setReceipt] = useState(null);
  const searchRef = useRef(null);
  // One key per basket, so a double click or a retry records the sale once
  const saleKey = useRef(crypto.randomUUID());

  const load = useCallback(async () => {
    const [products, stock, settings] = await Promise.all([
      supabase
        .from("products")
        .select(`id, name, generic_name, brand_name, sku, barcode, price, classification, vatable, pack_size, ${PACK_COLUMNS}`)
        .eq("is_archived", false)
        .order("name"),
      supabase.from("product_stock").select("product_id, available, is_tracked"),
      supabase.from("business_settings").select("vat_rate").maybeSingle(),
    ]);
    const failed = products.error ?? stock.error ?? settings.error;
    if (failed) {
      console.error(failed);
      setCatalogue((current) => ({ ...current, status: "failed" }));
      return;
    }
    setCatalogue({
      status: "ready",
      products: products.data,
      stock: new Map(stock.data.map((row) => [row.product_id, row])),
      vatRate: Number(settings.data?.vat_rate ?? 0),
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const available = (product) => catalogue.stock.get(product.id)?.available ?? 0;
  const reasonCantSell = (product) =>
    tillBlock(product, { isPharmacist }) ?? (available(product) < 1 ? "Out of stock" : null);

  const results = useMemo(() => searchProducts(catalogue.products, query), [catalogue.products, query]);
  const totals = basketTotals(basket, { vatRate: catalogue.vatRate, discount: canDiscount ? payment.discount : 0 });
  const change = payment.method === "cash" ? changeDue(totals.total, payment.tendered) : null;

  function add(product) {
    const reason = reasonCantSell(product);
    if (reason) {
      setProblem(`${product.name}: ${reason.toLowerCase()}.`);
      return;
    }
    setProblem("");
    setBasket((current) => addToBasket(current, product, startingOption(product, available(product) - piecesInBasket(current, product.id))));
    setQuery("");
    searchRef.current?.focus();
  }

  function onSearchKey(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const match = exactMatch(catalogue.products, query) ?? (results.length === 1 ? results[0] : null);
    if (match) add(match);
  }

  const setPay = (field) => (event) => setPayment((current) => ({ ...current, [field]: event.target.value }));

  const overStock = basket.filter((line) => piecesInBasket(basket, line.product.id) > available(line.product));
  const cashShort = payment.method === "cash" && payment.tendered !== "" && change < 0;
  const ready = basket.length > 0 && overStock.length === 0 && !cashShort && !busy;

  async function completeSale(event) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setProblem("");
    const discount = canDiscount ? Number(payment.discount || 0) : 0;
    const { data: saleId, error } = await supabase.rpc("complete_sale", {
      items: basket.map((line) => ({ product_id: line.product.id, quantity: line.quantity, sold_as: line.soldAs })),
      payment_method: payment.method,
      amount_paid: payment.method === "cash" && payment.tendered !== "" ? Number(payment.tendered) : null,
      payment_reference: payment.method === "cash" ? null : payment.reference,
      discount,
      discount_reason: discount > 0 ? payment.discountReason : null,
      client_key: saleKey.current,
    });
    if (error) {
      setBusy(false);
      setProblem(error.code?.startsWith("PT") ? error.message : "The sale didn't go through. Check your connection and try again.");
      return;
    }

    setBasket([]);
    setPayment(emptyPayment);
    saleKey.current = crypto.randomUUID();
    setBusy(false);
    load();
    try {
      setReceipt(await loadReceipt(saleId));
    } catch (failed) {
      console.error(failed);
      setReceipt({ failed: true, saleId });
    }
  }

  function newSale() {
    setReceipt(null);
    searchRef.current?.focus();
  }

  if (catalogue.status === "loading") return <p className="staff-muted" aria-busy="true">Loading the till…</p>;
  if (catalogue.status === "failed") return <LoadError onRetry={load} />;

  return (
    <>
      <div className="staff-head no-print">
        <h1>Till</h1>
        <Link to="/staff/sales" className="staff-btn">
          Today's sales
        </Link>
      </div>

      <div className="till no-print">
        <section className="panel till__search" aria-label="Find a product">
          <label className="staff-field">
            <span>Scan a barcode or search</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onSearchKey}
              placeholder="Name, generic name, SKU or barcode"
              autoComplete="off"
              autoFocus
            />
          </label>

          {query.trim() && results.length === 0 && <Empty>Nothing matches “{query.trim()}”.</Empty>}
          {results.length > 0 && (
            <ul className="till__results">
              {results.map((product) => {
                const reason = reasonCantSell(product);
                return (
                  <li key={product.id}>
                    <button type="button" className="till__result" onClick={() => add(product)} disabled={Boolean(reason)}>
                      <span className="till__result-name">
                        {product.name}
                        {product.pack_size && <small>{product.pack_size}</small>}
                      </span>
                      <span className="till__result-price">{formatPrice(sellingOptions(product)[0]?.price) ?? "—"}</span>
                      <span className={reason ? "till__result-note stock-danger" : "till__result-note"}>
                        {reason ?? `${stockText(available(product), product)} in stock`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!query.trim() && (
            <p className="staff-muted">
              Scanned items go straight into the basket. Prescription-only medicines are dispensed against a prescription,
              not sold here.
            </p>
          )}
        </section>

        <form className="panel till__basket" onSubmit={completeSale} aria-label="Basket">
          <h2 className="till__heading">
            Basket <span className="staff-muted">{totals.count > 0 && `${totals.count} item${totals.count === 1 ? "" : "s"}`}</span>
          </h2>

          {basket.length === 0 ? (
            <p className="staff-muted">Empty. Scan or search for a product to start a sale.</p>
          ) : (
            <ul className="till__lines">
              {basket.map((line) => {
                const { product, soldAs, quantity } = line;
                const options = sellingOptions(product);
                const option = optionFor(product, soldAs);
                const words = product.units_per_pack > 1 ? `${product.name}, ${option.label.toLowerCase()}` : product.name;
                return (
                  <li key={`${product.id}-${soldAs}`} className="till__line">
                    <span className="till__line-name">
                      {product.name}
                      {options.length > 1 ? (
                        <select
                          className="till__sold-as"
                          value={soldAs}
                          onChange={(event) => setBasket((current) => setSoldAs(current, line, event.target.value))}
                          aria-label={`How ${product.name} is sold`}
                        >
                          {options.map((choice) => (
                            <option key={choice.soldAs} value={choice.soldAs}>
                              {choice.label}, {formatPrice(choice.price)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <small>
                          {product.units_per_pack > 1 && `${option.label}, `}
                          {formatPrice(option.price)} each
                        </small>
                      )}
                      {overStock.includes(line) && (
                        <small className="stock-danger">Only {stockText(available(product), product)} in stock</small>
                      )}
                    </span>
                    <span className="till__qty">
                      <button
                        type="button"
                        className="till__qty-btn"
                        onClick={() => setBasket((current) => setQuantity(current, line, quantity - 1))}
                        aria-label={`One less ${words}`}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={quantity}
                        onChange={(event) =>
                          setBasket((current) => setQuantity(current, line, Math.floor(Number(event.target.value) || 0)))
                        }
                        aria-label={`Quantity of ${words}`}
                      />
                      <button
                        type="button"
                        className="till__qty-btn"
                        onClick={() => setBasket((current) => setQuantity(current, line, quantity + 1))}
                        aria-label={`One more ${words}`}
                      >
                        +
                      </button>
                    </span>
                    <span className="till__line-total">{formatPrice(Number(linePrice(line)) * quantity)}</span>
                  </li>
                );
              })}
            </ul>
          )}

          {canDiscount && basket.length > 0 && (
            <div className="staff-form__row">
              <label className="staff-field">
                <span>Discount (₦)</span>
                <input type="number" min="0" step="0.01" inputMode="decimal" value={payment.discount} onChange={setPay("discount")} />
              </label>
              {Number(payment.discount) > 0 && (
                <label className="staff-field">
                  <span>Reason</span>
                  <input value={payment.discountReason} onChange={setPay("discountReason")} maxLength={200} required minLength={3} />
                </label>
              )}
            </div>
          )}

          <dl className="till__totals">
            {totals.discount > 0 && (
              <>
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatPrice(totals.subtotal)}</dd>
                </div>
                <div>
                  <dt>Discount</dt>
                  <dd>−{formatPrice(totals.discount)}</dd>
                </div>
              </>
            )}
            <div className="till__total">
              <dt>Total</dt>
              <dd>{formatPrice(totals.total)}</dd>
            </div>
            {totals.vat > 0 && (
              <div>
                <dt>Includes VAT</dt>
                <dd>{formatPrice(totals.vat)}</dd>
              </div>
            )}
          </dl>

          <fieldset className="staff-choice staff-choice--inline">
            <legend>Paid by</legend>
            {Object.entries(PAYMENT_METHODS).map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="method" value={value} checked={payment.method === value} onChange={setPay("method")} />
                {label}
              </label>
            ))}
          </fieldset>

          {payment.method === "cash" ? (
            <div className="staff-form__row">
              <label className="staff-field">
                <span>Cash received (₦)</span>
                <small>Leave empty for the exact amount</small>
                <input type="number" min="0" step="0.01" inputMode="decimal" value={payment.tendered} onChange={setPay("tendered")} />
              </label>
              <p className={`till__change${cashShort ? " stock-danger" : ""}`} aria-live="polite">
                {change == null ? "" : cashShort ? `${formatPrice(-change)} short` : `Change ${formatPrice(change)}`}
              </p>
            </div>
          ) : (
            <label className="staff-field">
              <span>{payment.method === "card" ? "Card slip number" : "Transfer reference"}</span>
              <small>Optional</small>
              <input value={payment.reference} onChange={setPay("reference")} maxLength={80} />
            </label>
          )}

          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}

          <div className="till__actions">
            {basket.length > 0 && (
              <button type="button" className="staff-btn" onClick={() => setBasket([])} disabled={busy}>
                Clear
              </button>
            )}
            <button type="submit" className="staff-btn staff-btn--primary till__pay" disabled={!ready}>
              {busy ? "Completing…" : `Complete sale · ${formatPrice(totals.total)}`}
            </button>
          </div>
        </form>
      </div>

      <Modal open={Boolean(receipt)} title="Sale complete" onClose={newSale}>
        {receipt?.failed ? (
          <p>
            The sale went through, but the receipt didn't load.{" "}
            <Link to={`/staff/sales/${receipt.saleId}`}>Open the sale</Link> to print it.
          </p>
        ) : (
          receipt && (
            <Receipt
              sale={receipt.sale}
              items={receipt.sale.items}
              refunds={receipt.sale.refunds}
              cashier={receipt.cashier}
              footer={receipt.footer}
            />
          )
        )}
        <div className="staff-form__actions no-print">
          <button type="button" className="staff-btn" onClick={() => window.print()} disabled={receipt?.failed}>
            Print receipt
          </button>
          <button type="button" className="staff-btn staff-btn--primary" onClick={newSale} autoFocus>
            New sale
          </button>
        </div>
      </Modal>
    </>
  );
}
