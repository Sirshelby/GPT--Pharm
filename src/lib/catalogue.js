// Reads the product list for /products. Row-level security means visitors
// only ever get published products, whatever we ask for here.

export async function fetchCatalogue() {
  const { requireSupabase } = await import("./supabase.js");
  const supabase = requireSupabase();

  const [categories, products] = await Promise.all([
    supabase.from("product_categories").select("id, slug, name").order("sort_order").order("name"),
    supabase
      .from("products")
      .select("id, slug, name, description, pack_size, price, in_stock, image_path, category_id")
      .eq("is_published", true)
      .order("name"),
  ]);

  if (categories.error) throw categories.error;
  if (products.error) throw products.error;

  const imageBase = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/product-images/`;

  return {
    categories: categories.data,
    products: products.data.map((product) => ({
      ...product,
      imageUrl: product.image_path ? imageBase + encodeURI(product.image_path) : null,
    })),
  };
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
