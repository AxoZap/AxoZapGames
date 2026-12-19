import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { GoogleAuth } from "google-auth-library";
import { ratingsError } from './demonRatings';

type Bindings = {
	axozap_games: D1Database;
	CF_ACCESS_TEAM_DOMAIN?: string; // e.g. "https://axozap.cloudflareaccess.com"
	CF_ACCESS_AUD?: string;          // Shared Access application audience
	CF_ACCESS_AUD_GD?: string;       // Optional Geometry Dash Access audience
	GOOGLE_SERVICE_ACCOUNT?: string;
	GOOGLE_SHEET_ID?: string;
	GOOGLE_SHEET_NAME?: string;
	ADMIN_PASSWORD?: string;
};

type Demon = {
	id?: string;
	name: string;
	difficulty: string;
	rating?: string;
	gauntlet?: boolean;
	weekly?: boolean;
	event?: boolean;
	hidden?: boolean;
	attempts?: number;
	videoUrl?: string;
	levelId?: string;
	tier?: number | null;
	enjoyment?: number | null;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", logger(console.log));
app.use(
	"/*",
	cors({
		origin: "*",
		allowHeaders: ["Content-Type", "Authorization", "cf-access-jwt-assertion"],
		allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
		exposeHeaders: ["Content-Length"],
		maxAge: 600,
	})
);

// Validate a Cloudflare Access JWT properly using the team's public JWKS.
// Returns true only if the token is signed by Cloudflare and the AUD matches.
async function isAuthorized(c: any): Promise<boolean> {
	const teamDomain = c.env.CF_ACCESS_TEAM_DOMAIN;
	const aud = c.env.CF_ACCESS_AUD_GD || c.env.CF_ACCESS_AUD;

	// Both secrets must be configured – fail closed if missing
	if (!teamDomain || !aud) {
		console.error("CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD not configured");
		return false;
	}

	const token =
	c.req.header("cf-access-jwt-assertion") || // passed by frontend JS
	c.req.header("Cf-Access-Jwt-Assertion");   // injected by CF Access proxy

	if (!token) return false;

	try {
		// Fetch Cloudflare's public key set for this team
		const jwksUrl = `${teamDomain}/cdn-cgi/access/certs`;
		const jwksRes = await fetch(jwksUrl, { cf: { cacheEverything: true, cacheTtl: 3600 } } as any);
		if (!jwksRes.ok) {
			console.error("Failed to fetch JWKS:", jwksRes.status);
			return false;
		}
		const { keys } = (await jwksRes.json()) as { keys: JsonWebKey[] };

		// Try each key until one verifies
		for (const jwk of keys) {
			try {
				const cryptoKey = await crypto.subtle.importKey(
					"jwk",
					jwk,
					{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
					false,
					["verify"]
				);

				// Decode and verify the JWT
				const parts = token.split(".");
				if (parts.length !== 3) continue;

				const [headerB64, payloadB64, sigB64] = parts;
				const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

				// Convert base64url signature to ArrayBuffer
				const sigBytes = Uint8Array.from(
					atob(sigB64.replace(/-/g, "+").replace(/_/g, "/")),
												 (c) => c.charCodeAt(0)
				);

				const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, signingInput);
				if (!valid) continue;

				// Verify payload claims
				const payload = JSON.parse(atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/")));
				const now = Math.floor(Date.now() / 1000);

				if (payload.exp && payload.exp < now) return false;   // expired
				if (payload.nbf && payload.nbf > now) return false;   // not yet valid
				if (!(Array.isArray(payload.aud) ? payload.aud.includes(aud) : payload.aud === aud)) return false;         // wrong app

				return true;
			} catch {
				// Key didn't work, try next
			}
		}
		return false;
	} catch (err) {
		console.error("JWT validation error:", err);
		return false;
	}
}

// Keep the API's string IDs and booleans while storing typed columns in D1.
async function getDemons(db: D1Database, id?: string): Promise<Demon[]> {
	const query = db.prepare(`SELECT d.*, s.tier AS gddl_tier, s.avg_enjoyment AS gddl_avg_enjoyment,
    s.fetched_at AS gddl_fetched_at, s.status AS gddl_status
    FROM "Geometry Dash" d LEFT JOIN gd_gddl_snapshots s ON s.level_id = d.level_id ${id ? 'WHERE d.id = ?' : ''} ORDER BY d.id`);
	const { results } = await (id ? query.bind(Number(id)) : query).all();
	return results.map((row: any) => ({
		id: String(row.id),
		name: row.name,
		difficulty: row.difficulty,
		rating: row.rating,
		gauntlet: Boolean(row.gauntlet),
		weekly: Boolean(row.weekly),
		event: Boolean(row.event),
		...(row.hidden != null ? { hidden: Boolean(row.hidden) } : {}),
		...(row.attempts != null ? { attempts: Number(row.attempts) } : {}),
		...(row.video_url != null ? { videoUrl: row.video_url } : {}),
		...(row.level_id != null ? { levelId: row.level_id } : {}),
		tier: row.tier == null ? null : Number(row.tier),
		enjoyment: row.enjoyment == null ? null : Number(row.enjoyment),
		gddl: row.gddl_fetched_at ? {
			tier: row.rating === "Moon" ? null : row.gddl_tier, avgEnjoyment: row.gddl_avg_enjoyment,
			fetchedAt: row.gddl_fetched_at, status: row.gddl_status,
		} : null,
	}));
}

async function saveDemon(db: D1Database, demon: Demon & { id: string }): Promise<void> {
	await db.prepare(`
		INSERT INTO "Geometry Dash"
		(id, name, difficulty, rating, gauntlet, weekly, event, hidden, attempts, video_url, level_id, tier, enjoyment)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
		name = excluded.name, difficulty = excluded.difficulty, rating = excluded.rating,
		gauntlet = excluded.gauntlet, weekly = excluded.weekly, event = excluded.event,
		hidden = excluded.hidden, attempts = excluded.attempts,
		video_url = excluded.video_url, level_id = excluded.level_id,
		tier = CASE WHEN ? THEN excluded.tier ELSE "Geometry Dash".tier END,
		enjoyment = CASE WHEN ? THEN excluded.enjoyment ELSE "Geometry Dash".enjoyment END
	`).bind(
		Number(demon.id), demon.name, demon.difficulty, demon.rating ?? null,
		Number(Boolean(demon.gauntlet)), Number(Boolean(demon.weekly)), Number(Boolean(demon.event)),
		demon.hidden == null ? null : Number(Boolean(demon.hidden)), demon.attempts ?? null,
		demon.videoUrl ?? null, demon.levelId ?? null, demon.tier ?? null, demon.enjoyment ?? null,
		Number(Object.hasOwn(demon, 'tier')), Number(Object.hasOwn(demon, 'enjoyment'))
	).run();
}

// Google Sheets Sync Helpers
async function getGoogleAccessToken(serviceAccountJson?: string): Promise<string> {
	if (!serviceAccountJson) throw new Error("GOOGLE_SERVICE_ACCOUNT variable not set");
	const creds = JSON.parse(serviceAccountJson.trim());
	const auth = new GoogleAuth({
		credentials: {
			client_email: creds.client_email,
			private_key: creds.private_key,
		},
		scopes: ["https://www.googleapis.com/auth/spreadsheets"],
	});
	const client = await auth.getClient();
	const token = await client.getAccessToken();
	if (!token.token) throw new Error("Failed to get Google Access Token");
	return token.token;
}

async function appendDemonToSheet(env: Bindings, demon: Demon) {
	try {
		const sheetId = env.GOOGLE_SHEET_ID;
		const sheetName = env.GOOGLE_SHEET_NAME;
		if (!sheetId || !sheetName) return;

		const token = await getGoogleAccessToken(env.GOOGLE_SERVICE_ACCOUNT);
		const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(sheetName)}!A:A`;
		const readRes = await fetch(readUrl, { headers: { Authorization: `Bearer ${token}` } });

		let nextRow = 2;
		if (readRes.ok) {
			const readData = (await readRes.json()) as any;
			if (readData.values && readData.values.length > 0) {
				nextRow = readData.values.length + 1;
			}
		}

		const row = [
			demon.name,
			demon.difficulty,
			demon.rating || "",
			demon.gauntlet ? "TRUE" : "FALSE",
			demon.weekly ? "TRUE" : "FALSE",
			demon.event ? "TRUE" : "FALSE",
			demon.attempts?.toString() || "",
		];

		const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(sheetName)}!A${nextRow}:G${nextRow}?valueInputOption=USER_ENTERED`;
		await fetch(updateUrl, {
			method: "PUT",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
			body: JSON.stringify({ values: [row] }),
		});
	} catch (err) {
		console.error("Sheets Append Error:", err);
	}
}

// Routes
app.get("/api/health", (c) => c.json({ status: "ok" }));

app.get("/api/gd/demons", async (c) => {
	const sorted = await getDemons(c.env.axozap_games);

	const admin = await isAuthorized(c);
	if (admin) {
		return c.json(sorted);
	}

	// Public: hidden demons are completely invisible — removed from the list.
	// IDs are reassigned sequentially so there are no gaps that reveal hidden entries.
	const visible = sorted.filter((d: Demon) => !d.hidden);
	const sanitized = visible.map((d: Demon, i: number) => ({ ...d, id: String(i + 1) }));
	return c.json(sanitized);
});

app.post("/api/gd/demons", async (c) => {
	const body = await c.req.json();

	const validPassword =
	typeof body.password === "string" &&
	!!c.env.ADMIN_PASSWORD &&
	body.password === c.env.ADMIN_PASSWORD;

	if (!validPassword && !(await isAuthorized(c))) {
		return c.json({ error: "Unauthorized" }, 401);
	}

	const demon = body.demon;
	const error = ratingsError(demon);
	if (error) return c.json({ error }, 400);

	// Fetch existing demons to compute the next sequential integer ID
	const maxRow = await c.env.axozap_games.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM "Geometry Dash"').first<{ max_id: number }>();
	const nextId = String((maxRow?.max_id ?? 0) + 1);

	const demonWithId = { ...demon, id: nextId };
	await saveDemon(c.env.axozap_games, demonWithId);

	c.executionCtx.waitUntil(appendDemonToSheet(c.env, demonWithId));

	return c.json((await getDemons(c.env.axozap_games, demonWithId.id))[0]);
});

app.put("/api/gd/demons/:id", async (c) => {
	if (!await isAuthorized(c)) return c.json({ error: "Unauthorized" }, 401);
	const id = c.req.param("id");
	const body = await c.req.json();
	const demon = body.demon;
	const error = ratingsError(demon);
	if (error) return c.json({ error }, 400);

	const demonWithId = { ...demon, id };
	await saveDemon(c.env.axozap_games, demonWithId);
	return c.json((await getDemons(c.env.axozap_games, demonWithId.id))[0]);
});

app.delete("/api/gd/demons/:id", async (c) => {
	if (!await isAuthorized(c)) return c.json({ error: "Unauthorized" }, 401);
	const id = c.req.param("id");
	await c.env.axozap_games.prepare('DELETE FROM "Geometry Dash" WHERE id = ?').bind(Number(id)).run();
	return c.json({ success: true });
});

export default app;
