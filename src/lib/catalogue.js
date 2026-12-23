// Reads the product list for /products and each product's own page. Row-level security means visitors
// only ever get published products, whatever we ask for here.

export async function fetchCatalogue() {
  const { requireSupabase } = await import("./supabase.js");
  const supabase = requireSupabase();

  const [categories, products] = await Promise.all([
    supabase.from("product_categories").select("id, slug, name").order("sort_order").order("name"),
    supabase
      .from("products")
      .select(`${CARD_COLUMNS}, generic_name, brand_name, active_ingredient`)
      .eq("is_published", true)
      .order("name"),
  ]);

  if (categories.error) throw categories.error;
  if (products.error) throw products.error;

  return { categories: categories.data, products: products.data.map(withImage) };
}

const CARD_COLUMNS = "id, slug, name, description, pack_size, price, in_stock, image_path, category_id";

// One product for its own page, with a few others from the same shelf.
// Returns null when there's no published product at that address.
export async function fetchProduct(slug) {
  const { requireSupabase } = await import("./supabase.js");
  const supabase = requireSupabase();

  const { data: product, error } = await supabase
    .from("products")
    .select(
      `${CARD_COLUMNS}, generic_name, brand_name, active_ingredient, strength, dosage_form, manufacturer,
       nafdac_number, classification, storage_conditions, safety_notes, category:product_categories(slug, name)`
    )
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();
  if (error) throw error;
  if (!product) return null;

  let related = [];
  if (product.category_id) {
    const { data, error: relatedError } = await supabase
      .from("products")
      .select(CARD_COLUMNS)
      .eq("is_published", true)
      .eq("category_id", product.category_id)
      .neq("id", product.id)
      .order("in_stock", { ascending: false })
      .order("name")
      .limit(4);
    if (relatedError) console.error("Couldn't load related products:", relatedError);
    related = data ?? [];
  }

  return { product: withImage(product), related: related.map(withImage) };
}

function withImage(product) {
  const imageBase = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/product-images/`;
  return { ...product, imageUrl: product.image_path ? imageBase + encodeURI(product.image_path) : null };
}

// Every word has to appear somewhere in the name, description or the
// medicine's other names, so "paracetamol" finds Panadol too.
export function matchesSearch(product, search) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [product.name, product.description, product.generic_name, product.brand_name, product.active_ingredient]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export const SORTS = [
  { value: "name", label: "Name, A to Z" },
  { value: "price-low", label: "Price, low to high" },
  { value: "price-high", label: "Price, high to low" },
];

// Products without a price go last whichever way prices are sorted
export function sortProducts(products, sort) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  if (sort === "name") return [...products].sort(byName);
  const direction = sort === "price-high" ? -1 : 1;
  return [...products].sort((a, b) => {
    if (a.price == null || b.price == null) return (a.price == null) - (b.price == null) || byName(a, b);
    return direction * (Number(a.price) - Number(b.price)) || byName(a, b);
  });
}

const naira = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

// "₦1,500", or null when we'd rather people ask
export function formatPrice(price) {
  return price == null ? null : naira.format(Number(price));
}
