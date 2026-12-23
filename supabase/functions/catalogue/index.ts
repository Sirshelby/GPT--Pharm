// A read-only API for the medicines and other products on the website, for
// other apps and partners to list what the pharmacy sells.
//
//   GET /functions/v1/catalogue                    published products, 50 a page
//       ?q=paracetamol&category=pain-relief&in_stock=true&page=2&per_page=20
//   GET /functions/v1/catalogue/<slug>             one product
//   GET /functions/v1/catalogue/categories         the categories
//
// No key needed. It reads with the public key, so row-level security only
// ever lets out published products, the same as the website.
//
// Uses SUPABASE_URL and SUPABASE_ANON_KEY, which every Edge Function gets,
// plus SITE_URL (e.g. https://gptpharm.ng) for each product's link.

import { createClient } from "npm:@supabase/supabase-js@2";

import { COLUMNS, parseRequest, searchFilter, toPublic } from "./catalogue.ts";

const env = (name: string) => Deno.env.get(name) ?? "";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: unknown) {
  // Prices and stock change during the day, so answers are cached briefly
  const cache = status === 200 ? "public, max-age=300" : "no-store";
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Cache-Control": cache } });
}

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
const links = { storageUrl: env("SUPABASE_URL"), siteUrl: env("SITE_URL") };

Deno.serve(async (incoming) => {
  if (incoming.method === "OPTIONS") return new Response(null, { headers });
  if (incoming.method !== "GET") return reply(405, { message: "Only GET is supported." });

  const parsed = parseRequest(new URL(incoming.url));
  if (!parsed.ok) return reply(400, { message: parsed.message });
  const { request } = parsed;

  if (request.kind === "categories") {
    const { data, error } = await db.from("product_categories").select("slug, name").order("sort_order").order("name");
    if (error) return failed(error);
    return reply(200, { data });
  }

  if (request.kind === "product") {
    const { data, error } = await db
      .from("products")
      .select(COLUMNS)
      .eq("slug", request.slug)
      .eq("is_published", true)
      .maybeSingle();
    if (error) return failed(error);
    if (!data) return reply(404, { message: "There's no product at that address." });
    return reply(200, { data: toPublic(data, links) });
  }

  let query = db
    .from("products")
    .select(request.category ? COLUMNS.replace("category:product_categories(", "category:product_categories!inner(") : COLUMNS, {
      count: "exact",
    })
    .eq("is_published", true);
  for (const word of request.words) query = query.or(searchFilter(word));
  if (request.category) query = query.eq("category.slug", request.category);
  if (request.inStockOnly) query = query.eq("in_stock", true);

  const from = (request.page - 1) * request.perPage;
  const { data, error, count } = await query.order("name").order("slug").range(from, from + request.perPage - 1);
  // Asking for a page past the end
  if (error?.code === "PGRST103") return reply(200, { data: [], page: request.page, per_page: request.perPage, total: count ?? 0 });
  if (error) return failed(error);

  return reply(200, {
    data: data.map((row) => toPublic(row, links)),
    page: request.page,
    per_page: request.perPage,
    total: count ?? 0,
  });
});

function failed(error: unknown) {
  console.error("Catalogue query failed:", error);
  return reply(500, { message: "Something went wrong on our side. Please try again." });
}
