// Works out what a catalogue request asks for and what each product looks
// like in the answer. Kept separate from index.ts so it can be tested
// without a server.
//
// Only what's already on the public website goes out: no stock counts,
// cost prices, barcodes or anything about customers.

export const MAX_PER_PAGE = 100;

export const COLUMNS = `slug, name, description, generic_name, brand_name, active_ingredient, strength,
  dosage_form, pack_size, manufacturer, nafdac_number, classification, price, in_stock, image_path,
  updated_at, category:product_categories(slug, name)`;

export type ListRequest = {
  kind: "list";
  words: string[];
  category: string | null;
  inStockOnly: boolean;
  page: number;
  perPage: number;
};

export type Request =
  | ListRequest
  | { kind: "product"; slug: string }
  | { kind: "categories" };

type Parsed = { ok: true; request: Request } | { ok: false; message: string };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// The path after /catalogue: nothing for the list, "categories", or a
// product's slug
export function parseRequest(url: URL): Parsed {
  const rest = url.pathname.replace(/^.*?\/catalogue\/?/, "").replace(/\/$/, "");

  if (rest === "categories") return { ok: true, request: { kind: "categories" } };
  if (rest) {
    if (!SLUG.test(rest)) return { ok: false, message: "That isn't a product address." };
    return { ok: true, request: { kind: "product", slug: rest } };
  }

  const params = url.searchParams;
  const page = wholeNumber(params.get("page"), 1);
  const perPage = wholeNumber(params.get("per_page"), 50);
  if (page === null || page < 1) return { ok: false, message: "page must be 1 or more." };
  if (perPage === null || perPage < 1 || perPage > MAX_PER_PAGE) {
    return { ok: false, message: `per_page must be between 1 and ${MAX_PER_PAGE}.` };
  }

  const category = params.get("category");
  if (category && !SLUG.test(category)) return { ok: false, message: "That isn't a category." };

  return {
    ok: true,
    request: {
      kind: "list",
      words: searchWords(params.get("q") ?? ""),
      category: category || null,
      inStockOnly: params.get("in_stock") === "true",
      page,
      perPage,
    },
  };
}

function wholeNumber(value: string | null, fallback: number) {
  if (value === null || value === "") return fallback;
  return /^\d+$/.test(value) ? Number(value) : null;
}

// Letters, numbers and hyphens only, so nothing in a search can change the
// database filter it goes into
export function searchWords(q: string) {
  return q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
}

// Every word has to turn up in one of the medicine's names, the same as
// the search on /products
export function searchFilter(word: string) {
  return ["name", "generic_name", "brand_name", "active_ingredient"].map((column) => `${column}.ilike.*${word}*`).join(",");
}

type Row = Record<string, unknown> & {
  slug: string;
  price: number | string | null;
  image_path: string | null;
  category: { slug: string; name: string } | null;
};

export function toPublic(row: Row, links: { storageUrl: string; siteUrl: string }) {
  const { image_path, price, ...rest } = row;
  return {
    ...rest,
    price: price === null ? null : Number(price),
    currency: "NGN",
    image_url: image_path ? `${links.storageUrl}/storage/v1/object/public/product-images/${encodeURI(image_path)}` : null,
    url: links.siteUrl ? `${links.siteUrl.replace(/\/$/, "")}/products/${row.slug}` : null,
  };
}
