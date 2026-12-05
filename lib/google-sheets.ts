import { env } from "cloudflare:workers";

const SPREADSHEET_ID =
  "147JIMTiOxTymOUNOoFa5v5HOf-fu9YaiaZRggf8-hx0";

const GOOGLE_SCOPE =
  "https://www.googleapis.com/auth/spreadsheets.readonly";

const RANGES = {
  products: "'Products'!A1:K1000",
  variants: "'Variants'!A1:H1000",
  variantSizes: "'VariantSizes'!A1:G1000",
  sizeCharts: "'SizeCharts'!A1:J1000",
} as const;

type GoogleSheetRow = string[];

type GoogleSheetRange = {
  range: string;
  values?: GoogleSheetRow[];
};

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes =
    typeof input === "string"
      ? new TextEncoder().encode(input)
      : input;

  let binary = "";

  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + 8192)
    );
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodePrivateKey(pem: string): ArrayBuffer {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes.buffer;
}

let cachedAccessToken:
  | {
      value: string;
      expiresAt: number;
    }
  | null = null;

async function getGoogleAccessToken(): Promise<string> {
  const credentialsJson = env.GOOGLE_SERVICE_ACCOUNT_JSON;

  if (!credentialsJson) {
    throw new Error("Google service account credentials are missing.");
  }

  const credentials = JSON.parse(credentialsJson);
  const now = Math.floor(Date.now() / 1000);

  if ( cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) 
  {
    return cachedAccessToken.value;
  }

  const header = {
    alg: "RS256",
    typ: "JWT",
  };

  const claims = {
    iss: credentials.client_email,
    scope: GOOGLE_SCOPE,
    aud: credentials.token_uri,
    iat: now,
    exp: now + 3600,
  };

  const unsignedToken =
    base64UrlEncode(JSON.stringify(header)) +
    "." +
    base64UrlEncode(JSON.stringify(claims));

  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    decodePrivateKey(credentials.private_key),
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(unsignedToken)
  );

  const jwt =
    unsignedToken +
    "." +
    base64UrlEncode(new Uint8Array(signature));

  const tokenResponse = await fetch(credentials.token_uri, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type:
        "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenResponse.ok) {
    const error = await tokenResponse.text();

    throw new Error(
      `Google authentication failed (${tokenResponse.status}): ${error}`
    );
  }

  const tokenData = await tokenResponse.json<{
    access_token: string;
    expires_in: number;
  }>();

  cachedAccessToken = {
    value: tokenData.access_token,
    expiresAt: Date.now() + tokenData.expires_in * 1000,
  };

  return cachedAccessToken.value;
}

export async function readCatalogueSheets() {
  const accessToken = await getGoogleAccessToken();

  const params = new URLSearchParams();

  Object.values(RANGES).forEach((range) => {
    params.append("ranges", range);
  });

  params.set("majorDimension", "ROWS");
  params.set("valueRenderOption", "FORMATTED_VALUE");

  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchGet?${params.toString()}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!response.ok) {
    const error = await response.text();

    throw new Error(
      `Google Sheets request failed (${response.status}): ${error}`
    );
  }

  const result = await response.json<{
    spreadsheetId: string;
    valueRanges: GoogleSheetRange[];
  }>();

  if (result.valueRanges.length !== 4) {
    throw new Error(
      `Expected 4 worksheet ranges, received ${result.valueRanges.length}.`
    );
  }

  const [products, variants, variantSizes, sizeCharts] =
    result.valueRanges;

  const getRows = (sheet: GoogleSheetRange): GoogleSheetRow[] => {
    const rows = sheet.values ?? [];

    // Remove completely empty trailing rows.
    return rows.filter((row) =>
      row.some((cell) => cell.trim() !== "")
    );
  };

  const data = {
    products: getRows(products),
    variants: getRows(variants),
    variantSizes: getRows(variantSizes),
    sizeCharts: getRows(sizeCharts),
  };

  const sheets = Object.entries(data).map(([name, rows]) => ({
    name,
    headers: rows[0] ?? [],
    populatedRows: Math.max(0, rows.length - 1),
  }));

  return {
    spreadsheetId: result.spreadsheetId,
    fetchedAt: new Date().toISOString(),
    data,
    sheets,
  };
}
