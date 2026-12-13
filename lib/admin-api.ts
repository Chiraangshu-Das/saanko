import { ADMIN_SIZES, type AdminAvailability, type AdminDiscountType, type AdminProductRecord, type AdminProductSizeGroup, type AdminSize, type AdminSizeChartRecord, type AdminSizeGroup } from "./admin-types";

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface AdminEnv {
  ADMIN_PASSWORD?: string;
  ADMIN_OWNER_PASSWORD?: string;
  ADMIN_CLIENT_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  GOOGLE_SPREADSHEET_ID?: string;
  GOOGLE_SHEET_ID?: string;
  R2_PUBLIC_BASE_URL?: string;
  SAANKO_IMAGES?: R2BucketLike;
}

type SheetName = "Products" | "Variants" | "VariantSizes" | "SizeCharts";
type SheetMeta = { sheetId: number; rowCount: number; columnCount: number };
type SheetRows = { meta: SheetMeta; rows: string[][] };
type Workbook = { spreadsheetId: string; token: string; sheets: Record<SheetName, SheetRows> };

type DraftImage = { url?: string; uploadId?: string };
type DraftSizeGroup = { sizes: string[]; price: number | string; discountType: string; discountValue?: number | string | null; stockQuantity?: number | string | null; variantKeys: string[] };
type DraftVariant = {
  clientKey: string;
  variantId?: string | null;
  publicVariantId?: string | null;
  color: string;
  colorHex?: string;
  badges?: string[];
  availability: string;
  images: DraftImage[];
};
type DraftProduct = {
  productId?: string | null;
  publicSlug?: string | null;
  title: string;
  description?: string;
  tags?: string;
  category: string;
  subcategory: string;
  topHighlights?: string;
  style?: string;
  about?: string;
  sizeChartRef?: string | null;
  variants: DraftVariant[];
  sizeGroups: DraftSizeGroup[];
};
type DraftSizeChart = {
  clientKey: string;
  sizeChartId?: string;
  originalChartName?: string;
  chartName: string;
  measurements: {
    measurement: string;
    unit: string;
    values: Partial<Record<AdminSize, string>>;
  }[];
};
type PublishPayload = { updates: { mode: "create" | "edit"; product: DraftProduct }[]; newSizeCharts: DraftSizeChart[] };

type CellValue = string | number | null;
type RowWrite = { values: CellValue[] };

const COOKIE_NAME = "saanko_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 45 * 1024 * 1024;
const PRODUCT_HEADERS = ["product_id", "product_title", "product_description", "product_tags", "product_category", "product_subcategory", "top_highlights", "style", "about_the_product", "size_chart_id", "public_slug"];
const VARIANT_HEADERS = ["product_id", "variant_id", "product_color", "color_hex", "badge", "availability", "images", "public_variant_id"];
const VARIANT_SIZE_HEADERS = ["product_id", "variant_id", "sizes", "price", "discount_type", "discount_value", "stock_quantity"];
const SIZE_CHART_HEADERS = ["size_chart_id", "chart_name", "measurement", "unit", "XS", "S", "M", "L", "XL", "2XL"];

let cachedGoogleToken: { token: string; expiresAt: number } | null = null;

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const outputHeaders = new Headers(headers);
  outputHeaders.set("Content-Type", "application/json; charset=utf-8");
  outputHeaders.set("Cache-Control", "no-store, private");
  outputHeaders.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers: outputHeaders });
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomId(length = 16): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, length).toLowerCase();
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

async function hmac(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return base64Url(new Uint8Array(signature));
}

function parseCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("Cookie") ?? "";
  for (const entry of cookieHeader.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    if (entry.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(entry.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function createSession(secret: string, role: "owner" | "client"): Promise<string> {
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  return `${payload}.${await hmac(payload, secret)}`;
}

async function readSession(request: Request, secret: string): Promise<{ role: "owner" | "client" } | null> {
  const token = parseCookie(request, COOKIE_NAME);
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = await hmac(payload, secret);
  if (!constantTimeEqual(signature, expected)) return null;
  try {
    const session = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as { role?: string; exp?: number };
    if (!session.exp || session.exp <= Math.floor(Date.now() / 1000)) return null;
    if (session.role !== "owner" && session.role !== "client") return null;
    return { role: session.role };
  } catch {
    return null;
  }
}

function cookieHeader(request: Request, value: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function enforceSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function cleanString(value: unknown): string {
  return String(value ?? "").trim();
}

function splitComma(value: string): string[] {
  return [...new Set(value.split(",").map((part) => part.trim()).filter(Boolean))];
}

function splitLines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function splitMulti(value: string): string[] {
  return [...new Set(value.split(/[,;\r\n]+/).map((part) => part.trim()).filter(Boolean))];
}

function parseKeyValues(value: string): { key: string; value: string }[] {
  return value.split(/[\r\n]+/).map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const separator = entry.indexOf(":");
    if (separator < 1 || separator === entry.length - 1) throw new Error(`Invalid key:value entry: ${entry}`);
    return { key: entry.slice(0, separator).trim(), value: entry.slice(separator + 1).trim() };
  });
}

function slugify(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-+/g, "-");
}

function uniqueSlug(base: string, used: Set<string>, prefix: string): string {
  const safeBase = slugify(base) || prefix;
  let candidate = "";
  do candidate = `${safeBase}-${randomId(6)}`;
  while (used.has(candidate));
  used.add(candidate);
  return candidate;
}

function parseNumber(value: unknown): number | null {
  const text = cleanString(value);
  if (!text) return null;
  const result = Number(text);
  return Number.isFinite(result) ? result : null;
}

function parseProductCatalogue(sheets: Record<SheetName, SheetRows>): { products: AdminProductRecord[]; sizeCharts: AdminSizeChartRecord[] } {
  const products = new Map<string, AdminProductRecord>();
  const chartRows = new Map<string, AdminSizeChartRecord>();
  for (const row of sheets.Products.rows.slice(1)) {
    const productId = cleanString(row[0]);
    if (!productId) continue;
    products.set(productId, {
      productId,
      publicSlug: cleanString(row[10]),
      title: cleanString(row[1]),
      description: cleanString(row[2]),
      tags: splitComma(cleanString(row[3])),
      category: cleanString(row[4]),
      subcategory: cleanString(row[5]),
      topHighlights: parseKeyValues(cleanString(row[6])),
      style: parseKeyValues(cleanString(row[7])),
      about: splitLines(cleanString(row[8])),
      sizeChartId: cleanString(row[9]) || null,
      sizeChartName: null,
      sizeGroups: [],
      variants: [],
    });
  }
  for (const row of sheets.Variants.rows.slice(1)) {
    const productId = cleanString(row[0]);
    const product = products.get(productId);
    const variantId = cleanString(row[1]);
    if (!product || !variantId) continue;
    product.variants.push({
      variantId,
      publicVariantId: cleanString(row[7]),
      color: cleanString(row[2]),
      colorHex: cleanString(row[3]),
      badges: splitComma(cleanString(row[4])),
      availability: (cleanString(row[5]) || "Available") as AdminAvailability,
      images: splitMulti(cleanString(row[6])),
      sizeGroups: [],
    });
  }
  for (const row of sheets.VariantSizes.rows.slice(1)) {
    const productId = cleanString(row[0]);
    const product = products.get(productId);
    if (!product) continue;
    const variantReferences = splitMulti(cleanString(row[1]));
    const targetVariants = variantReferences.some((item) => item.toLowerCase() === "all")
      ? product.variants
      : product.variants.filter((variant) => variantReferences.includes(variant.variantId));
    if (!targetVariants.length) continue;
    const sizeRaw = splitMulti(cleanString(row[2]));
    const sizes = sizeRaw.some((item) => item.toLowerCase() === "all") ? [...ADMIN_SIZES] : sizeRaw.filter((size): size is AdminSize => (ADMIN_SIZES as readonly string[]).includes(size));
    const price = parseNumber(row[3]) ?? 0;
    const discountType = (cleanString(row[4]) || "None") as AdminDiscountType;
    const discountValue = parseNumber(row[5]);
    const stockQuantity = parseNumber(row[6]);
    const group: AdminSizeGroup = { sizes, price, discountType, discountValue, stockQuantity };
    const variantIds = targetVariants.map((variant) => variant.variantId);
    product.sizeGroups.push({ ...group, variantIds } as AdminProductSizeGroup);
    for (const variant of targetVariants) variant.sizeGroups.push({ ...group });
  }
  // A chart is a collection of measurement rows. Group by its chart name,
  // not only by column A: older/formula-generated sheets can contain a
  // different evaluated ID on each measurement row. Keep the first ID as
  // the canonical ID and remember every row ID as an alias for product links.
  const chartIdAliases = new Map<string, string>();
  for (const row of sheets.SizeCharts.rows.slice(1)) {
    const rowChartId = cleanString(row[0]);
    const chartName = cleanString(row[1]);
    const measurement = cleanString(row[2]);
    const unit = cleanString(row[3]);
    if (!chartName || !measurement || !unit) continue;
    const chartKey = chartName.trim().toLocaleLowerCase();
    let chart = chartRows.get(chartKey);
    if (!chart) {
      chart = { sizeChartId: rowChartId, chartName, measurements: [] };
      chartRows.set(chartKey, chart);
    }
    if (!chart.sizeChartId && rowChartId) chart.sizeChartId = rowChartId;
    if (rowChartId && chart.sizeChartId) chartIdAliases.set(rowChartId, chart.sizeChartId);
    const values: Partial<Record<AdminSize, string>> = {};
    ADMIN_SIZES.forEach((size, index) => {
      const value = cleanString(row[index + 4]);
      if (value) values[size] = value;
    });
    chart.measurements.push({ measurement, unit, values });
  }
  const sizeCharts = [...chartRows.values()]
    .filter((chart) => Boolean(chart.sizeChartId))
    .sort((a, b) => a.chartName.localeCompare(b.chartName));
  const chartsById = new Map<string, string>();
  for (const chart of sizeCharts) chartsById.set(chart.sizeChartId, chart.chartName);
  for (const product of products.values()) {
    if (product.sizeChartId) {
      const canonicalId = chartIdAliases.get(product.sizeChartId) ?? product.sizeChartId;
      product.sizeChartId = canonicalId;
      product.sizeChartName = chartsById.get(canonicalId) ?? null;
    }
  }
  for (const product of products.values()) {
    for (const variant of product.variants) {
      variant.sizeGroups.sort((a, b) => ADMIN_SIZES.indexOf(a.sizes[0] ?? "XS") - ADMIN_SIZES.indexOf(b.sizes[0] ?? "XS"));
    }
  }
  return { products: [...products.values()], sizeCharts };
}

function base64Bytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getValidatedImageBytes(file: File): Promise<ArrayBuffer> {
  const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error(`${file.name} must be a JPG, PNG, WebP or AVIF image.`);
  }

  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error(`${file.name} must be larger than 0 bytes and no larger than 12 MB.`);
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...bytes.slice(start, start + length));

  let signatureMatches = false;

  if (file.type === "image/jpeg") {
    signatureMatches = bytes.length >= 3 &&
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  } else if (file.type === "image/png") {
    signatureMatches = bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      ascii(1, 3) === "PNG" &&
      bytes[4] === 0x0d && bytes[5] === 0x0a &&
      bytes[6] === 0x1a && bytes[7] === 0x0a;
  } else if (file.type === "image/webp") {
    signatureMatches = bytes.length >= 12 &&
      ascii(0, 4) === "RIFF" &&
      ascii(8, 4) === "WEBP";
  } else if (file.type === "image/avif") {
    signatureMatches = bytes.length >= 12 &&
      ascii(4, 4) === "ftyp" &&
      ["avif", "avis"].includes(ascii(8, 4));
  }

  if (!signatureMatches) {
    throw new Error(`${file.name} does not appear to contain a valid ${file.type.replace("image/", "").toUpperCase()} image.`);
  }

  return buffer;
}

async function getGoogleToken(env: AdminEnv): Promise<string> {
  if (cachedGoogleToken && cachedGoogleToken.expiresAt > Date.now() + 60_000) return cachedGoogleToken.token;
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not configured.");
  let account: { client_email?: string; private_key?: string; private_key_id?: string };
  try { account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON); }
  catch { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON."); }
  if (!account.client_email || !account.private_key) throw new Error("Service account JSON must contain client_email and private_key.");
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", ...(account.private_key_id ? { kid: account.private_key_id } : {}) };
  const claims = { iss: account.client_email, scope: "https://www.googleapis.com/auth/spreadsheets", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 };
  const unsigned = `${base64Url(new TextEncoder().encode(JSON.stringify(header)))}.${base64Url(new TextEncoder().encode(JSON.stringify(claims)))}`;
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyBytes = base64Bytes(pem);
  const keyBuffer = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyBuffer).set(keyBytes);
  const key = await crypto.subtle.importKey( "pkcs8", keyBuffer,{name: "RSASSA-PKCS1-v1_5", hash: "SHA-256",},false,["sign"]);
  const signature = await crypto.subtle.sign( "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${base64Url(new Uint8Array(signature))}`;
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const tokenData = await response.json() as { access_token?: string; expires_in?: number; error_description?: string };
  if (!response.ok || !tokenData.access_token) throw new Error(tokenData.error_description || "Google OAuth token request failed.");
  cachedGoogleToken = { token: tokenData.access_token, expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000 };
  return tokenData.access_token;
}

async function googleFetch<T>(url: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  const text = await response.text();
  let data: unknown = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
  if (!response.ok) {
    const message = typeof data === "object" && data !== null && "error" in data ? JSON.stringify((data as { error: unknown }).error) : `Google Sheets API returned ${response.status}.`;
    throw new Error(message);
  }
  return data as T;
}

function sheetRange(title: string, columns: string): string {
  return `'${title.replace(/'/g, "''")}'!A:${columns}`;
}

async function loadWorkbook(env: AdminEnv): Promise<Workbook> {
  const spreadsheetId = env.GOOGLE_SPREADSHEET_ID || env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error("Set GOOGLE_SPREADSHEET_ID to the ID in your Google Sheets URL.");
  const token = await getGoogleToken(env);
  const root = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;
  const metadata = await googleFetch<{ sheets?: { properties?: { sheetId?: number; title?: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[] }>(`${root}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`, token);
  const required: SheetName[] = ["Products", "Variants", "VariantSizes", "SizeCharts"];
  const sheetMap = new Map<string, SheetMeta>();
  for (const sheet of metadata.sheets ?? []) {
    const properties = sheet.properties;
    if (properties?.title && typeof properties.sheetId === "number") {
      sheetMap.set(properties.title, { sheetId: properties.sheetId, rowCount: properties.gridProperties?.rowCount ?? 1000, columnCount: properties.gridProperties?.columnCount ?? 26 });
    }
  }
  for (const name of required) if (!sheetMap.has(name)) throw new Error(`Google spreadsheet is missing the required tab: ${name}.`);
  const ranges = [sheetRange("Products", "K"), sheetRange("Variants", "H"), sheetRange("VariantSizes", "G"), sheetRange("SizeCharts", "J")];
  const url = new URL(`${root}/values:batchGet`);
  for (const range of ranges) url.searchParams.append("ranges", range);
  url.searchParams.set("majorDimension", "ROWS");
  // Read calculated values rather than formula expressions. Several catalogue
  // columns use formulas for IDs/references, and the admin must receive their
  // evaluated values to associate products and size-chart rows correctly.
  url.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
  const valueResult = await googleFetch<{ valueRanges?: { values?: unknown[][] }[] }>(url.toString(), token);
  const values = valueResult.valueRanges ?? [];
  const names: SheetName[] = ["Products", "Variants", "VariantSizes", "SizeCharts"];
  const sheets = {} as Record<SheetName, SheetRows>;
  names.forEach((name, index) => {
    sheets[name] = {
      meta: sheetMap.get(name)!,
      rows: (values[index]?.values ?? []).map((row) => (row ?? []).map((cell) => String(cell ?? ""))),
    };
  });
  const expectedHeaders: Record<SheetName, string[]> = { Products: PRODUCT_HEADERS, Variants: VARIANT_HEADERS, VariantSizes: VARIANT_SIZE_HEADERS, SizeCharts: SIZE_CHART_HEADERS };
  for (const name of names) {
    const actual = sheets[name].rows[0] ?? [];
    for (let index = 0; index < expectedHeaders[name].length; index += 1) {
      if (cleanString(actual[index]) !== expectedHeaders[name][index]) throw new Error(`${name} header ${index + 1} must be "${expectedHeaders[name][index]}". Please preserve the existing sheet schema.`);
    }
  }
  return { spreadsheetId, token, sheets };
}

function isBlankRow(row: string[] | undefined): boolean {
  return !row || row.every((value) => !cleanString(value));
}

function findRow(rows: string[][], column: number, value: string): number | null {
  for (let index = 1; index < rows.length; index += 1) if (cleanString(rows[index]?.[column]) === value) return index + 1;
  return null;
}

function rowsForProduct(rows: string[][], column: number, productId: string): number[] {
  const output: number[] = [];
  for (let index = 1; index < rows.length; index += 1) if (cleanString(rows[index]?.[column]) === productId) output.push(index + 1);
  return output;
}

function createAllocator(sheet: SheetRows): () => number {
  const reserved = new Set<number>();
  let cursor = 2;
  let nextAppendedRow = Math.max(sheet.meta.rowCount, sheet.rows.length) + 1;
  return () => {
    while (cursor <= Math.max(sheet.meta.rowCount, sheet.rows.length + 1)) {
      const rowNumber = cursor++;
      if (!reserved.has(rowNumber) && isBlankRow(sheet.rows[rowNumber - 1])) {
        reserved.add(rowNumber);
        return rowNumber;
      }
    }
    const rowNumber = nextAppendedRow++;
    reserved.add(rowNumber);
    return rowNumber;
  };
}

function addRowWrite(map: Map<number, RowWrite>, rowNumber: number, values: CellValue[]): void {
  map.set(rowNumber, { values });
}

function addRowClear(map: Map<number, RowWrite>, rowNumber: number, width: number): void {
  map.set(rowNumber, { values: Array.from({ length: width }, () => null) });
}

const FIXED_CATEGORY_SUBCATEGORIES: Record<string, readonly string[]> = {
  Men: ["Kurtas", "Shirts"],
  Women: ["Dresses & Coord Sets", "Sarees"],
  Kids: ["Boys", "Girls"],
  "The Family Edit": ["Couple Sets", "Family Sets"],
};

function validateDraftProduct(product: DraftProduct): void {
  if (!cleanString(product.title)) throw new Error("Product title is required.");
  const category = cleanString(product.category);
  const categoryKey = ["family", "family edit", "the family edit"].includes(category.toLowerCase()) ? "The Family Edit" : category;
  const subcategory = cleanString(product.subcategory);
  if (!categoryKey || !FIXED_CATEGORY_SUBCATEGORIES[categoryKey]) throw new Error("Choose one of the fixed Saanko categories.");
  if (!FIXED_CATEGORY_SUBCATEGORIES[categoryKey].includes(subcategory)) throw new Error("Choose a subcategory that belongs to the selected category.");
  if (!Array.isArray(product.variants) || product.variants.length === 0) throw new Error("Add at least one variant before continuing.");
  const variantKeys = new Set<string>();
  for (const [variantIndex, variant] of product.variants.entries()) {
    if (!cleanString(variant.clientKey) || variantKeys.has(variant.clientKey)) throw new Error("Every variant must have a unique client key.");
    variantKeys.add(variant.clientKey);
    if (!cleanString(variant.color)) throw new Error(`Variant ${variantIndex + 1}: colour name is required.`);
    if (!["Available", "Unavailable", "Coming Soon"].includes(variant.availability)) throw new Error(`Variant ${variantIndex + 1}: choose a valid availability.`);
  }
  if (!Array.isArray(product.sizeGroups) || product.sizeGroups.length === 0) throw new Error("Add at least one VariantSizes pricing row.");
  const assignedByVariant = new Map<string, Set<string>>();
  for (const [groupIndex, group] of product.sizeGroups.entries()) {
    const targets = [...new Set((group.variantKeys ?? []).filter((key) => variantKeys.has(key)))];
    if (!targets.length) throw new Error(`VariantSizes row ${groupIndex + 1}: select at least one variant.`);
    const sizes = group.sizes.some((item) => item.toLowerCase() === "all") ? [...ADMIN_SIZES] : group.sizes.filter((item): item is AdminSize => (ADMIN_SIZES as readonly string[]).includes(item));
    if (!sizes.length) throw new Error(`VariantSizes row ${groupIndex + 1}: select at least one size.`);
    const price = parseNumber(group.price);
    if (price === null || price <= 0) throw new Error(`VariantSizes row ${groupIndex + 1}: enter a price greater than zero.`);
    const discountType = group.discountType as AdminDiscountType;
    if (!["None", "Percentage", "Fixed Amount"].includes(discountType)) throw new Error(`VariantSizes row ${groupIndex + 1}: invalid discount type.`);
    const discountValue = parseNumber(group.discountValue) ?? 0;
    if (discountValue < 0 || (discountType === "Percentage" && discountValue > 100) || (discountType === "Fixed Amount" && discountValue > price)) throw new Error(`VariantSizes row ${groupIndex + 1}: discount value is invalid.`);
    const stock = parseNumber(group.stockQuantity);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) throw new Error(`VariantSizes row ${groupIndex + 1}: stock quantity must be a non-negative whole number.`);
    for (const key of targets) {
      const assigned = assignedByVariant.get(key) ?? new Set<string>();
      for (const size of sizes) {
        if (assigned.has(size)) throw new Error(`VariantSizes row ${groupIndex + 1}: ${size} is assigned more than once to the same variant.`);
        assigned.add(size);
      }
      assignedByVariant.set(key, assigned);
    }
  }
}

function rowValuesToCellData(values: CellValue[]): { userEnteredValue?: { stringValue?: string; numberValue?: number } }[] {
  return values.map((value) => {
    if (value === null || value === "") return {};
    return typeof value === "number" ? { userEnteredValue: { numberValue: value } } : { userEnteredValue: { stringValue: String(value) } };
  });
}

function updateRequestsForSheet(sheet: SheetRows, writes: Map<number, RowWrite>, width: number): { requests: unknown[]; requiredRowCount: number } {
  if (writes.size === 0) return { requests: [], requiredRowCount: sheet.meta.rowCount };
  const sorted = [...writes.keys()].sort((a, b) => a - b);
  const requests: unknown[] = [];
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const start = run[0];
    const end = run[run.length - 1];
    requests.push({ updateCells: {
      range: { sheetId: sheet.meta.sheetId, startRowIndex: start - 1, endRowIndex: end, startColumnIndex: 0, endColumnIndex: width },
      rows: run.map((rowNumber) => ({ values: rowValuesToCellData(writes.get(rowNumber)!.values) })),
      fields: "userEnteredValue",
    } });
    run = [];
  };
  for (const rowNumber of sorted) {
    if (run.length && rowNumber !== run[run.length - 1] + 1) flush();
    run.push(rowNumber);
  }
  flush();
  return { requests, requiredRowCount: Math.max(sheet.meta.rowCount, sorted[sorted.length - 1]) };
}

async function writeWorkbookBatch(workbook: Workbook, writes: Record<SheetName, Map<number, RowWrite>>): Promise<void> {
  const widths: Record<SheetName, number> = { Products: PRODUCT_HEADERS.length, Variants: VARIANT_HEADERS.length, VariantSizes: VARIANT_SIZE_HEADERS.length, SizeCharts: SIZE_CHART_HEADERS.length };
  const requests: unknown[] = [];
  for (const name of ["Products", "Variants", "VariantSizes", "SizeCharts"] as SheetName[]) {
    const { requests: sheetRequests, requiredRowCount } = updateRequestsForSheet(workbook.sheets[name], writes[name], widths[name]);
    if (requiredRowCount > workbook.sheets[name].meta.rowCount) {
      requests.push({ appendDimension: { sheetId: workbook.sheets[name].meta.sheetId, dimension: "ROWS", length: requiredRowCount - workbook.sheets[name].meta.rowCount } });
    }
    requests.push(...sheetRequests);
  }
  if (!requests.length) return;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(workbook.spreadsheetId)}:batchUpdate`;
  await googleFetch(url, workbook.token, { method: "POST", body: JSON.stringify({ requests, includeSpreadsheetInResponse: false }) });
}

function makeEmptyWrites(): Record<SheetName, Map<number, RowWrite>> {
  return { Products: new Map(), Variants: new Map(), VariantSizes: new Map(), SizeCharts: new Map() };
}

function collectR2Urls(products: AdminProductRecord[]): Set<string> {
  return new Set(products.flatMap((product) => product.variants.flatMap((variant) => variant.images)));
}

function getR2Key(urlValue: string, env: AdminEnv): string | null {
  if (!env.R2_PUBLIC_BASE_URL) return null;

  try {
    const base = new URL(env.R2_PUBLIC_BASE_URL);
    const value = new URL(urlValue);

    if (
      value.origin !== base.origin ||
      value.search ||
      value.hash ||
      value.username ||
      value.password
    ) {
      return null;
    }

    const prefix = base.pathname.replace(/\/+$/, "");
    const imagePath = value.pathname;

    // Require a path-segment boundary so "/images-evil" cannot match "/images".
    if (prefix && imagePath !== prefix && !imagePath.startsWith(`${prefix}/`)) {
      return null;
    }

    const encodedKey = prefix
      ? imagePath.slice(prefix.length).replace(/^\/+/, "")
      : imagePath.replace(/^\/+/, "");
    const key = decodeURIComponent(encodedKey);
    const segments = key.split("/");

    if (
      !key.startsWith("catalogue/") ||
      key.includes("\\") ||
      key.includes("\0") ||
      segments.some((segment) => segment === "." || segment === "..")
    ) {
      return null;
    }

    return key;
  } catch {
    return null;
  }
}

async function deleteR2Keys(keys: string[], env: AdminEnv): Promise<void> {
  if (!env.SAANKO_IMAGES || !keys.length) return;

  // The R2 Workers API accepts at most 1,000 keys per delete call.
  for (let index = 0; index < keys.length; index += 1000) {
    await env.SAANKO_IMAGES.delete(keys.slice(index, index + 1000));
  }
}

async function cleanupOrphanedImages(before: Set<string>, after: Set<string>, env: AdminEnv): Promise<string[]> {
  if (!env.SAANKO_IMAGES) return [];

  const removed = [...new Set(
    [...before]
      .filter((url) => !after.has(url))
      .map((url) => getR2Key(url, env))
      .filter((key): key is string => Boolean(key))
  )];

  if (!removed.length) return [];

  try {
    await deleteR2Keys(removed, env);
    return [];
  } catch (error) {
    return [`Google Sheets were updated, but ${removed.length} unused R2 image(s) could not be deleted: ${String(error)}`];
  }
}

async function fetchCatalogue(env: AdminEnv): Promise<{ workbook: Workbook; products: AdminProductRecord[]; sizeCharts: AdminSizeChartRecord[] }> {
  const workbook = await loadWorkbook(env);
  const parsed = parseProductCatalogue(workbook.sheets);
  return { workbook, ...parsed };
}

async function handleCatalogue(env: AdminEnv): Promise<Response> {
  const { products, sizeCharts } = await fetchCatalogue(env);
  const categories = Object.keys(FIXED_CATEGORY_SUBCATEGORIES);
  const subcategories = Object.values(FIXED_CATEGORY_SUBCATEGORIES).flat();
  const colors = [...new Set(products.flatMap((product) => product.variants.map((variant) => variant.color)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const defaultBadges = [
    "Trending", "Viral", "Hot", "Best Seller", "Top Rated", "New", "Just In",
    "New Arrival", "Limited Edition", "Drop", "Exclusive", "Low Stock", "Festive", "Everyday",
  ];
  const assignedBadges = products.flatMap((product) => product.variants.flatMap((variant) => variant.badges)).filter(Boolean);
  const badges = [...new Set([...defaultBadges, ...assignedBadges])];
  return json({ products, sizeCharts, categories, subcategories, colors, badges, updatedAt: new Date().toISOString() });
}

type SheetAllocators = Record<SheetName, () => number>;

function writeProductUpdate(workbook: Workbook, product: DraftProduct, resolvedImages: Map<string, string>, chartIds: Map<string, string>, writes: Record<SheetName, Map<number, RowWrite>>, usedIds: { productIds: Set<string>; variantIds: Set<string>; publicSlugs: Set<string>; publicVariantIds: Set<string> }, allocators: SheetAllocators): string {
  const productId = cleanString(product.productId) || `prd_${randomId(14)}`;
  if (!product.productId && usedIds.productIds.has(productId)) throw new Error("Could not allocate a unique product ID. Please retry.");
  usedIds.productIds.add(productId);
  const currentProductRow = findRow(workbook.sheets.Products.rows, 0, productId);
  const productRow = currentProductRow ?? allocators.Products();
  const suppliedPublicSlug = cleanString(product.publicSlug);
  const existingPublicSlug = currentProductRow
    ? cleanString(workbook.sheets.Products.rows[currentProductRow - 1]?.[10])
    : "";
  if (
    suppliedPublicSlug &&
    usedIds.publicSlugs.has(suppliedPublicSlug) &&
    suppliedPublicSlug !== existingPublicSlug
  ) {
    throw new Error(`The public product URL slug "${suppliedPublicSlug}" is already in use.`);
  }
  const publicSlug = suppliedPublicSlug || uniqueSlug(product.title, usedIds.publicSlugs, "product");
  if (suppliedPublicSlug) usedIds.publicSlugs.add(suppliedPublicSlug);
  const sizeChartRef = cleanString(product.sizeChartRef);
  const existingChartIds = new Set(workbook.sheets.SizeCharts.rows.slice(1).map((row) => cleanString(row[0])).filter(Boolean));
  if (sizeChartRef && !chartIds.has(sizeChartRef) && !existingChartIds.has(sizeChartRef)) {
    throw new Error(`The selected size chart "${sizeChartRef}" no longer exists. Refresh the catalogue and choose it again.`);
  }
  const sizeChartId = sizeChartRef ? chartIds.get(sizeChartRef) ?? sizeChartRef : "";
  const tags = splitComma(cleanString(product.tags)).join(", ");
  const highlights = parseKeyValues(cleanString(product.topHighlights)).map((pair) => `${pair.key}: ${pair.value}`).join("\n");
  const style = parseKeyValues(cleanString(product.style)).map((pair) => `${pair.key}: ${pair.value}`).join("\n");
  const about = splitLines(cleanString(product.about)).join("\n");
  addRowWrite(writes.Products, productRow, [productId, cleanString(product.title), cleanString(product.description), tags, cleanString(product.category), cleanString(product.subcategory), highlights, style, about, sizeChartId, publicSlug]);

  const oldVariantRows = rowsForProduct(workbook.sheets.Variants.rows, 0, productId);
  const oldVariantById = new Map<string, number>();
  for (const rowNumber of oldVariantRows) {
    const variantId = cleanString(workbook.sheets.Variants.rows[rowNumber - 1]?.[1]);
    if (variantId) oldVariantById.set(variantId, rowNumber);
  }
  const reusedVariantRows = new Set<number>();
  const oldSizeRows = rowsForProduct(workbook.sheets.VariantSizes.rows, 0, productId);
  const availableOldSizeRows = [...oldSizeRows];
  const usedSizeRows = new Set<number>();
  const variantIdsForProduct = new Set<string>();
  const variantIdByClientKey = new Map<string, string>();
  const preassignedVariantRows = new Map<string, number>();

  // Reserve all retained variant rows before assigning any new variants. This
  // prevents a new variant at the top of the form from taking a row belonging
  // to an existing variant that appears later in the form.
  for (const variant of product.variants) {
    const variantId = cleanString(variant.variantId);
    const matchedRow = variantId ? oldVariantById.get(variantId) : undefined;
    if (matchedRow) {
      preassignedVariantRows.set(variant.clientKey, matchedRow);
      reusedVariantRows.add(matchedRow);
    }
  }
  const releasedVariantRows = oldVariantRows.filter((rowNumber) => !reusedVariantRows.has(rowNumber));
  let releasedVariantIndex = 0;

  for (const variant of product.variants) {
    let variantId = cleanString(variant.variantId);
    if (!variantId) {
      do {
        variantId = `var_${randomId(14)}`;
      } while (usedIds.variantIds.has(variantId));
    }
    if (variantIdsForProduct.has(variantId)) throw new Error(`Duplicate variant ID ${variantId} in ${product.title}.`);
    const assignedRow = preassignedVariantRows.get(variant.clientKey);
    if (!assignedRow && usedIds.variantIds.has(variantId)) {
      throw new Error(`Variant ID "${variantId}" is already used by another catalogue variant.`);
    }
    usedIds.variantIds.add(variantId);
    variantIdsForProduct.add(variantId);
    variantIdByClientKey.set(variant.clientKey, variantId);
    const rowNumber = assignedRow ?? releasedVariantRows[releasedVariantIndex++] ?? allocators.Variants();
    reusedVariantRows.add(rowNumber);
    const existingPublicVariantId = assignedRow
      ? cleanString(workbook.sheets.Variants.rows[assignedRow - 1]?.[7])
      : "";
    const suppliedPublicVariantId = cleanString(variant.publicVariantId);
    if (
      suppliedPublicVariantId &&
      usedIds.publicVariantIds.has(suppliedPublicVariantId) &&
      suppliedPublicVariantId !== existingPublicVariantId
    ) {
      throw new Error(`The public variant URL ID "${suppliedPublicVariantId}" is already in use.`);
    }
    const publicVariantId = suppliedPublicVariantId || uniqueSlug(variant.color, usedIds.publicVariantIds, "variant");
    usedIds.publicVariantIds.add(publicVariantId);
    const images = variant.images.map((image) => image.uploadId ? resolvedImages.get(image.uploadId) : cleanString(image.url)).filter(Boolean) as string[];
    addRowWrite(writes.Variants, rowNumber, [productId, variantId, cleanString(variant.color), cleanString(variant.colorHex), (variant.badges ?? []).map(cleanString).filter(Boolean).join(", "), variant.availability, images.join("\n"), publicVariantId]);

  }
  for (const group of product.sizeGroups) {
    const requestedSizes = group.sizes.some((size) => size.toLowerCase() === "all") ? [...ADMIN_SIZES] : group.sizes.filter((size): size is AdminSize => (ADMIN_SIZES as readonly string[]).includes(size));
    const sizes = requestedSizes.length === ADMIN_SIZES.length ? "All" : requestedSizes.join(", ");
    const price = parseNumber(group.price)!;
    const discountType = group.discountType as AdminDiscountType;
    const discountValue = parseNumber(group.discountValue);
    const stockQuantity = parseNumber(group.stockQuantity);
    const targetVariantIds = [...new Set((group.variantKeys ?? []).map((key) => variantIdByClientKey.get(key)).filter((id): id is string => Boolean(id)))];
    if (!targetVariantIds.length) throw new Error("A VariantSizes row has no valid target variants.");
    const sizeRow = availableOldSizeRows.find((candidate) => !usedSizeRows.has(candidate)) ?? allocators.VariantSizes();
    usedSizeRows.add(sizeRow);
    addRowWrite(writes.VariantSizes, sizeRow, [productId, targetVariantIds.join(", "), sizes, price, discountType, discountType === "None" ? null : discountValue, stockQuantity]);
  }
  for (const rowNumber of oldVariantRows) if (!reusedVariantRows.has(rowNumber)) addRowClear(writes.Variants, rowNumber, VARIANT_HEADERS.length);
  for (const rowNumber of oldSizeRows) if (!usedSizeRows.has(rowNumber)) addRowClear(writes.VariantSizes, rowNumber, VARIANT_SIZE_HEADERS.length);
  return productId;
}

function buildInitialIdSets(workbook: Workbook) {
  return {
    productIds: new Set(workbook.sheets.Products.rows.slice(1).map((row) => cleanString(row[0])).filter(Boolean)),
    variantIds: new Set(workbook.sheets.Variants.rows.slice(1).map((row) => cleanString(row[1])).filter(Boolean)),
    publicSlugs: new Set(workbook.sheets.Products.rows.slice(1).map((row) => cleanString(row[10])).filter(Boolean)),
    publicVariantIds: new Set(workbook.sheets.Variants.rows.slice(1).map((row) => cleanString(row[7])).filter(Boolean)),
  };
}

async function publishUpdates(request: Request, env: AdminEnv): Promise<Response> {
  const form = await request.formData();
  const rawPayload = form.get("manifest");
  if (typeof rawPayload !== "string") throw new Error("Upload manifest is missing.");
  const payload = JSON.parse(rawPayload) as PublishPayload;
  if (!Array.isArray(payload.updates) || !payload.updates.length) throw new Error("There are no staged product updates to upload.");
  const { workbook, products: beforeProducts } = await fetchCatalogue(env);

  const usedIds = buildInitialIdSets(workbook);
  const chartIds = new Map<string, string>();
  const writes = makeEmptyWrites();
  const allocators: SheetAllocators = {
    Products: createAllocator(workbook.sheets.Products),
    Variants: createAllocator(workbook.sheets.Variants),
    VariantSizes: createAllocator(workbook.sheets.VariantSizes),
    SizeCharts: createAllocator(workbook.sheets.SizeCharts),
  };
  const allocatedImages = new Map<string, string>();
  const uploadedKeys: string[] = [];
  let sheetCommitted = false;
  try {
    const editedChartIds = new Set<string>();
    for (const chart of payload.newSizeCharts ?? []) {
      const chartName = cleanString(chart.chartName);
      if (!chartName) throw new Error("Every size chart needs a name.");
      if (!chart.measurements?.length) throw new Error(`Size chart ${chartName} needs at least one measurement row.`);

      const isEdit = Boolean(cleanString(chart.sizeChartId));
      const chartId = isEdit ? cleanString(chart.sizeChartId) : `sc_${randomId(16)}`;
      if (isEdit) {
        if (editedChartIds.has(chartId)) throw new Error(`Size chart ${chartName} was included more than once in this upload.`);
        editedChartIds.add(chartId);
        const originalName = cleanString(chart.originalChartName);
        const existingRows = workbook.sheets.SizeCharts.rows
          .map((row, index) => ({ row, rowNumber: index + 1 }))
          .filter(({ row, rowNumber }) => rowNumber > 1 && (
            cleanString(row[0]) === chartId ||
            (originalName && cleanString(row[1]).toLocaleLowerCase() === originalName.toLocaleLowerCase())
          ));
        if (!existingRows.length) throw new Error(`Size chart ${chartName} no longer exists. Refresh the catalogue and try again.`);
        chartIds.set(chart.clientKey, chartId);
        const seen = new Set<string>();
        chart.measurements.forEach((measurement, index) => {
          const name = cleanString(measurement.measurement);
          const unit = cleanString(measurement.unit);
          if (!name || !unit) throw new Error(`Size chart ${chartName}: every measurement needs a name and unit.`);
          const uniqueness = `${name.toLowerCase()}::${unit.toLowerCase()}`;
          if (seen.has(uniqueness)) throw new Error(`Size chart ${chartName}: duplicate measurement ${name}.`);
          seen.add(uniqueness);
          const row = [chartId, chartName, name, unit, ...ADMIN_SIZES.map((size) => cleanString(measurement.values[size]))];
          const targetRow = existingRows[index]?.rowNumber ?? allocators.SizeCharts();
          addRowWrite(writes.SizeCharts, targetRow, row);
        });
        for (const oldRow of existingRows.slice(chart.measurements.length)) {
          addRowClear(writes.SizeCharts, oldRow.rowNumber, SIZE_CHART_HEADERS.length);
        }
      } else {
        chartIds.set(chart.clientKey, chartId);
        const seen = new Set<string>();
        for (const measurement of chart.measurements) {
          const name = cleanString(measurement.measurement);
          const unit = cleanString(measurement.unit);
          if (!name || !unit) throw new Error(`Size chart ${chartName}: every measurement needs a name and unit.`);
          const uniqueness = `${name.toLowerCase()}::${unit.toLowerCase()}`;
          if (seen.has(uniqueness)) throw new Error(`Size chart ${chartName}: duplicate measurement ${name}.`);
          seen.add(uniqueness);
          const row = [chartId, chartName, name, unit, ...ADMIN_SIZES.map((size) => cleanString(measurement.values[size]))];
          addRowWrite(writes.SizeCharts, allocators.SizeCharts(), row);
        }
      }
    }

    const preparedUpdates = payload.updates.map((update) => {
      if (update.mode === "edit" && !update.product.productId) throw new Error("An edited catalogue product is missing its product ID.");
      if (update.mode === "create" && update.product.productId) throw new Error("A new product must not contain an existing product ID.");
      const productId = update.product.productId || `prd_${randomId(14)}`;
      if (update.mode === "create" && usedIds.productIds.has(productId)) throw new Error("Product ID collision. Please retry.");
      if (update.mode === "create") usedIds.productIds.add(productId);
      const oldProduct = beforeProducts.find((product) => product.productId === productId);
      if (update.mode === "edit" && !oldProduct) throw new Error(`Product ${productId} no longer exists. Refresh the catalogue and try again.`);
      return { ...update, product: { ...update.product, productId, publicSlug: update.product.publicSlug || oldProduct?.publicSlug || "" } };
    });
    const seenProductIds = new Set<string>();
    for (const update of preparedUpdates) {
      const productId = update.product.productId!;
      if (seenProductIds.has(productId)) throw new Error(`Product ${productId} appears more than once in the update queue.`);
      seenProductIds.add(productId);
    }

    const imageUploadList: {
      uploadId: string;
      file: File;
      bytes: ArrayBuffer;
      productId: string;
      variantId: string;
    }[] = [];
    let totalBytes = 0;
    for (const update of preparedUpdates) {
      for (const variant of update.product.variants) {
        const actualVariantId = variant.variantId || `var_${randomId(14)}`;
        variant.variantId = actualVariantId;
        for (const image of variant.images) {
          if (!image.uploadId) continue;
          const fileValue = form.get(`file:${image.uploadId}`);
          if (!(fileValue instanceof File)) throw new Error(`Image ${image.uploadId} was not attached to the publish request.`);
          if (fileValue.size <= 0 || fileValue.size > MAX_IMAGE_BYTES) {
            throw new Error(`${fileValue.name} must be larger than 0 bytes and no larger than 12 MB.`);
          }
          totalBytes += fileValue.size;
          const bytes = await getValidatedImageBytes(fileValue);
          imageUploadList.push({
            uploadId: image.uploadId,
            file: fileValue,
            bytes,
            productId: update.product.productId!,
            variantId: actualVariantId,
          });
        }
      }
    }
    if (totalBytes > MAX_TOTAL_IMAGE_BYTES) throw new Error("The batch exceeds the 45 MB total image limit.");
    if (imageUploadList.length && (!env.SAANKO_IMAGES || !env.R2_PUBLIC_BASE_URL)) throw new Error("R2 is not configured. Add the SAANKO_IMAGES binding and R2_PUBLIC_BASE_URL first.");
    const base = (env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
    for (const upload of imageUploadList) {
      const extension = upload.file.type === "image/png" ? "png" : upload.file.type === "image/webp" ? "webp" : upload.file.type === "image/avif" ? "avif" : "jpg";
      const key = `catalogue/${upload.productId}/${upload.variantId}/${randomId(20)}.${extension}`;
      await env.SAANKO_IMAGES!.put(key, upload.bytes, { httpMetadata: { contentType: upload.file.type, cacheControl: "public, max-age=31536000, immutable" }, customMetadata: { uploadedAt: new Date().toISOString(), originalName: upload.file.name.slice(0, 200) } });
      uploadedKeys.push(key);
      allocatedImages.set(upload.uploadId, `${base}/${key}`);
    }

    for (const update of preparedUpdates) {
      validateDraftProduct(update.product);
      writeProductUpdate(workbook, update.product, allocatedImages, chartIds, writes, usedIds, allocators);
    }
    await writeWorkbookBatch(workbook, writes);
    sheetCommitted = true;
    const refreshed = await fetchCatalogue(env).catch(() => null);
    const afterImages = refreshed ? collectR2Urls(refreshed.products) : new Set<string>();
    const cleanupWarnings = refreshed ? await cleanupOrphanedImages(collectR2Urls(beforeProducts), afterImages, env) : ["Catalogue was published, but the post-publish image cleanup check could not run. No old images were deleted."];
    return json({ success: true, updatedProducts: preparedUpdates.length, uploadedImages: uploadedKeys.length, cleanupWarnings, message: "All staged products were written to Google Sheets." });
  } catch (error) {
    if (!sheetCommitted && uploadedKeys.length && env.SAANKO_IMAGES) {
      await deleteR2Keys(uploadedKeys, env).catch(() => undefined);
    }
    throw error;
  }
}

async function deleteProduct(productId: string, env: AdminEnv): Promise<Response> {
  if (!productId) return json({ error: "Product ID is required." }, 400);
  const { workbook, products } = await fetchCatalogue(env);
  const product = products.find((item) => item.productId === productId);
  if (!product) return json({ error: "Product was not found. Refresh the catalogue." }, 404);
  const writes = makeEmptyWrites();
  const productRow = findRow(workbook.sheets.Products.rows, 0, productId);
  if (productRow) addRowClear(writes.Products, productRow, PRODUCT_HEADERS.length);
  for (const row of rowsForProduct(workbook.sheets.Variants.rows, 0, productId)) addRowClear(writes.Variants, row, VARIANT_HEADERS.length);
  for (const row of rowsForProduct(workbook.sheets.VariantSizes.rows, 0, productId)) addRowClear(writes.VariantSizes, row, VARIANT_SIZE_HEADERS.length);
  await writeWorkbookBatch(workbook, writes);
  const refreshed = await fetchCatalogue(env).catch(() => null);
  const cleanupWarnings = refreshed ? await cleanupOrphanedImages(collectR2Urls(products), collectR2Urls(refreshed.products), env) : ["Product was deleted from Google Sheets, but image cleanup could not be verified. No images were deleted."];
  return json({ success: true, cleanupWarnings });
}

export async function handleAdminRequest(request: Request, env: AdminEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    if (!enforceSameOrigin(request)) return json({ error: "Cross-origin requests are not accepted." }, 403);
    if (!env.ADMIN_SESSION_SECRET) return json({ error: "ADMIN_SESSION_SECRET is not configured." }, 500);
    let password = "";
    try { password = cleanString((await request.json() as { password?: string }).password); } catch { return json({ error: "Enter the panel password." }, 400); }
    const ownerPassword = env.ADMIN_OWNER_PASSWORD || env.ADMIN_PASSWORD;
    const clientPassword = env.ADMIN_CLIENT_PASSWORD;
    let role: "owner" | "client" | null = null;
    if (ownerPassword && constantTimeEqual(password, ownerPassword)) role = "owner";
    else if (clientPassword && constantTimeEqual(password, clientPassword)) role = "client";
    if (!role) return json({ error: "Incorrect password." }, 401);
    const token = await createSession(env.ADMIN_SESSION_SECRET, role);
    return json({ success: true, role }, 200, { "Set-Cookie": cookieHeader(request, token, SESSION_SECONDS) });
  }

  if (url.pathname === "/api/admin/logout" && request.method === "POST") {
    if (!enforceSameOrigin(request)) return json({ error: "Cross-origin requests are not accepted." }, 403);
    return json({ success: true }, 200, { "Set-Cookie": cookieHeader(request, "", 0) });
  }

  if (!env.ADMIN_SESSION_SECRET) return json({ error: "Admin session secret is not configured." }, 500);
  const session = await readSession(request, env.ADMIN_SESSION_SECRET);
  if (url.pathname === "/api/admin/session" && request.method === "GET") return json({ authenticated: Boolean(session), role: session?.role ?? null });
  if (!session) return json({ error: "Authentication required." }, 401);
  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && !enforceSameOrigin(request)) return json({ error: "Cross-origin requests are not accepted." }, 403);

  try {
    if (url.pathname === "/api/admin/catalogue" && request.method === "GET") return await handleCatalogue(env);
    if (url.pathname === "/api/admin/publish" && request.method === "POST") return await publishUpdates(request, env);
    if (url.pathname === "/api/admin/product" && request.method === "DELETE") return await deleteProduct(url.searchParams.get("productId") ?? "", env);
    return json({ error: "Admin endpoint not found." }, 404);
  } catch (error) {
    console.error("Saanko admin request failed:", error);
    const message = error instanceof Error ? error.message : "Unexpected admin operation error.";
    return json({ error: message }, 500);
  }
}
