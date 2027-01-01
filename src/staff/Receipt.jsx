import { business } from "../content/site.js";
import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { formatDateTime } from "./format.js";
import { PAYMENT_METHODS } from "./till.js";

// A till receipt, sized to print on an 80mm receipt printer or as a
// narrow column on A4. Used straight after a sale and for reprints.
export default function Receipt({ sale, items, refunds = [], cashier, footer }) {
  const refunded = refunds.reduce((sum, refund) => sum + Number(refund.amount), 0);

  return (
    <div className="receipt">
      <header className="receipt__head">
        <strong>{business.name}</strong>
        {business.address && <span>{business.address}</span>}
        {business.phone && <span>{business.phone}</span>}
        {business.pcnPremisesNumber && <span>PCN premises no. {business.pcnPremisesNumber}</span>}
      </header>

      <dl className="receipt__meta">
        <div>
          <dt>Receipt</dt>
          <dd>{sale.reference}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{formatDateTime(sale.created_at)}</dd>
        </div>
        {sale.prescription?.reference && (
          <div>
            <dt>Prescription</dt>
            <dd>{sale.prescription.reference}</dd>
          </div>
        )}
        {cashier && (
          <div>
            <dt>Served by</dt>
            <dd>{cashier}</dd>
          </div>
        )}
      </dl>

      <table className="receipt__items">
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                {item.product_name}
                <span className="receipt__qty">
                  {item.quantity} × {formatPrice(item.unit_price)}
                  {item.unit_label && ` (${item.unit_label})`}
                </span>
                {item.prescription_item?.directions && (
                  <span className="receipt__qty">{item.prescription_item.directions}</span>
                )}
              </td>
              <td>{formatPrice(item.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="receipt__totals">
        {Number(sale.discount) > 0 && (
          <>
            <div>
              <dt>Subtotal</dt>
              <dd>{formatPrice(sale.subtotal)}</dd>
            </div>
            <div>
              <dt>Discount</dt>
              <dd>−{formatPrice(sale.discount)}</dd>
            </div>
          </>
        )}
        <div className="receipt__total">
          <dt>Total</dt>
          <dd>{formatPrice(sale.total)}</dd>
        </div>
        {Number(sale.vat_total) > 0 && (
          <div>
            <dt>Includes VAT</dt>
            <dd>{formatPrice(sale.vat_total)}</dd>
          </div>
        )}
        <div>
          <dt>{PAYMENT_METHODS[sale.payment_method]}</dt>
          <dd>{formatPrice(sale.amount_paid)}</dd>
        </div>
        {Number(sale.change_given) > 0 && (
          <div>
            <dt>Change</dt>
            <dd>{formatPrice(sale.change_given)}</dd>
          </div>
        )}
        {refunded > 0 && (
          <div>
            <dt>Refunded</dt>
            <dd>−{formatPrice(refunded)}</dd>
          </div>
        )}
      </dl>

      {footer && <p className="receipt__footer">{footer}</p>}
    </div>
  );
}

// Everything a receipt needs: the sale with its lines and refunds, who
// served, and the footer from the business settings
export async function loadReceipt(saleId) {
  const { data: sale, error } = await supabase
    .from("sales")
    .select(
      "*, prescription:prescription_requests(reference), items:sale_items(*, prescription_item:prescription_items(directions)), refunds(*, items:refund_items(*))",
    )
    .eq("id", saleId)
    .order("product_name", { referencedTable: "sale_items" })
    .order("created_at", { referencedTable: "refunds" })
    .maybeSingle();
  if (error) throw error;
  if (!sale) return null;

  const [{ data: cashier }, { data: settings }] = await Promise.all([
    supabase.from("staff_members").select("full_name").eq("user_id", sale.sold_by).maybeSingle(),
    supabase.from("business_settings").select("receipt_footer").maybeSingle(),
  ]);
  return { sale, cashier: cashier?.full_name ?? null, footer: settings?.receipt_footer ?? null };
}
