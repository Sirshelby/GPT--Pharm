import assert from "node:assert/strict";

import { parseRequest, searchFilter, searchWords, toPublic } from "./catalogue.ts";

const at = (path: string) => parseRequest(new URL(`https://x.supabase.co/functions/v1${path}`));

assert.deepEqual(at("/catalogue"), {
  ok: true,
  request: { kind: "list", words: [], category: null, inStockOnly: false, page: 1, perPage: 50 },
});
assert.deepEqual(at("/catalogue?q=Panadol%20Extra&category=pain-relief&in_stock=true&page=2&per_page=20"), {
  ok: true,
  request: { kind: "list", words: ["panadol", "extra"], category: "pain-relief", inStockOnly: true, page: 2, perPage: 20 },
});
assert.deepEqual(at("/catalogue/categories"), { ok: true, request: { kind: "categories" } });
assert.deepEqual(at("/catalogue/panadol-500mg/"), { ok: true, request: { kind: "product", slug: "panadol-500mg" } });
// Supabase sometimes passes the path without /functions/v1
assert.deepEqual(parseRequest(new URL("http://localhost/catalogue/categories")), { ok: true, request: { kind: "categories" } });

assert.equal(at("/catalogue/Not A Slug").ok, false);
assert.equal(at("/catalogue?page=0").ok, false);
assert.equal(at("/catalogue?page=two").ok, false);
assert.equal(at("/catalogue?per_page=500").ok, false);
assert.equal(at("/catalogue?category=../staff").ok, false);

// Nothing that could change the filter gets through
assert.deepEqual(searchWords("para,name.eq.x)(%*"), ["para", "name", "eq", "x"]);
assert.deepEqual(searchWords("vitamin-c 1000mg"), ["vitamin-c", "1000mg"]);
assert.equal(searchWords("a b c d e f g").length, 5);
assert.equal(searchFilter("para"), "name.ilike.*para*,generic_name.ilike.*para*,brand_name.ilike.*para*,active_ingredient.ilike.*para*");

const row = {
  slug: "panadol-500mg",
  name: "Panadol 500mg",
  price: "1500.00",
  image_path: "panadol box.jpg",
  in_stock: true,
  category: { slug: "pain-relief", name: "Pain relief" },
};
assert.deepEqual(toPublic(row, { storageUrl: "https://x.supabase.co", siteUrl: "https://gptpharm.ng/" }), {
  slug: "panadol-500mg",
  name: "Panadol 500mg",
  price: 1500,
  currency: "NGN",
  in_stock: true,
  category: { slug: "pain-relief", name: "Pain relief" },
  image_url: "https://x.supabase.co/storage/v1/object/public/product-images/panadol%20box.jpg",
  url: "https://gptpharm.ng/products/panadol-500mg",
});
const askForPrice = toPublic({ ...row, price: null, image_path: null }, { storageUrl: "https://x.supabase.co", siteUrl: "" });
assert.equal(askForPrice.price, null);
assert.equal(askForPrice.image_url, null);
assert.equal(askForPrice.url, null);

console.log("catalogue checks passed");
