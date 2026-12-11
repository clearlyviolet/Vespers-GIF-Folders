/**
 * Host-neutral GIPHY client for search, trending, anonymous customer IDs,
 * best-effort analytics, and native chat-link sending.
 */
import type { VesperDiscordAdapter, VesperHttpAdapter, VesperKeyValueStore } from "../adapter-contract";
import {
    getGiphyAnalyticsUrl,
    isGiphyShareUrl,
    readGiphyPage,
    type VesperGiphyGif,
    type VesperGiphyPage
} from "./giphy";
import { VESPER_STORAGE_KEYS } from "./persistence";

export type VesperGiphyErrorCode =
    | "api-key-missing"
    | "query-too-long"
    | "rate-limit"
    | "invalid-api-key"
    | "http-error"
    | "invalid-payload"
    | "fetch-unavailable"
    | "fetch-failed"
    | "missing-channel"
    | "invalid-share-url"
    | "send-failed";

export interface VesperGiphyError {
    code: VesperGiphyErrorCode;
    message: string;
    status?: number;
}

export type VesperGiphyResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: VesperGiphyError };

export interface VesperGiphyServiceOptions {
    http: VesperHttpAdapter;
    storage: VesperKeyValueStore;
    discord: VesperDiscordAdapter;
    now(): number;
    pageSize?: number;
}

const GIPHY_BASE = "https://api.giphy.com/v1";
const DEFAULT_PAGE_SIZE = 24;
const MAX_QUERY_LENGTH = 50;

export class VesperGiphyService {
    private customerIdByKey = new Map<string, string>();
    private activeCustomerId: string | null = null;

    constructor(private readonly options: VesperGiphyServiceOptions) {}

    async search(
        apiKey: string,
        query: string,
        offset = 0,
        language: "en" | "pt" = "en"
    ): Promise<VesperGiphyResult<VesperGiphyPage>> {
        const key = apiKey.trim();
        if (!key) return fail("api-key-missing", "Configure a GIPHY API key in Vesper settings.");
        if (query.length > MAX_QUERY_LENGTH) {
            return fail("query-too-long", "GIPHY search terms must be 50 characters or fewer.");
        }
        const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
        const customerId = await this.getCustomerId(key);
        if (!customerId.ok) return customerId;
        this.activeCustomerId = customerId.value;

        const params = new URLSearchParams({
            api_key: key,
            limit: String(this.options.pageSize ?? DEFAULT_PAGE_SIZE),
            offset: String(safeOffset),
            rating: "pg-13",
            bundle: "messaging_non_clips",
            lang: language,
            customer_id: customerId.value
        });
        const searching = query.trim().length > 0;
        if (searching) params.set("q", query.trim());
        const endpoint = searching ? "search" : "trending";
        let response;
        try {
            response = await this.options.http.get(GIPHY_BASE + "/gifs/" + endpoint + "?" + params.toString(), {
                maxBytes: 2 * 1024 * 1024,
                timeoutMs: 15_000
            });
        } catch {
            return fail("fetch-failed", "Could not reach GIPHY.");
        }
        if (response.status === 429) return fail("rate-limit", "GIPHY rate limit reached. Try again later.", 429);
        if (response.status === 401 || response.status === 403) {
            return fail("invalid-api-key", "GIPHY rejected the configured API key.", response.status);
        }
        if (response.status < 200 || response.status >= 300) {
            return fail("http-error", "GIPHY request failed (HTTP " + response.status + ").", response.status);
        }

        let payload: unknown;
        try {
            payload = JSON.parse(await response.body.text());
        } catch {
            return fail("invalid-payload", "GIPHY returned an unreadable response.");
        }
        if (!isRecord(payload)) return fail("invalid-payload", "GIPHY returned an invalid response.");
        if (isRecord(payload.meta) && typeof payload.meta.status === "number" && payload.meta.status >= 400) {
            return fail("http-error", typeof payload.meta.msg === "string" ? payload.meta.msg : "GIPHY returned an API error.", payload.meta.status);
        }
        return { ok: true, value: readGiphyPage(payload, safeOffset) };
    }

    async trending(apiKey: string, offset = 0, language: "en" | "pt" = "en"): Promise<VesperGiphyResult<VesperGiphyPage>> {
        return this.search(apiKey, "", offset, language);
    }

    /** Best-effort analytics; a tracking failure never blocks browsing or sending. */
    async track(gif: VesperGiphyGif, action: "onload" | "onclick" | "onsent"): Promise<boolean> {
        const analyticsUrl = getGiphyAnalyticsUrl(gif, action);
        if (!analyticsUrl) return false;
        try {
            const url = new URL(analyticsUrl);
            const customerId = this.activeCustomerId;
            if (!customerId) return false;
            url.searchParams.set("customer_id", customerId);
            url.searchParams.set("ts", String(this.options.now()));
            const response = await this.options.http.get(url.toString(), { timeoutMs: 5_000, maxBytes: 1024 });
            return response.status >= 200 && response.status < 400;
        } catch {
            return false;
        }
    }

    async sendToChat(gif: VesperGiphyGif, channelId?: string): Promise<VesperGiphyResult<void>> {
        if (!isGiphyShareUrl(gif.url)) return fail("invalid-share-url", "GIPHY did not provide a valid share URL.");
        const channel = channelId ?? this.options.discord.getActiveChannelId();
        if (!channel) return fail("missing-channel", "There is no active Discord channel.");
        try {
            await this.options.discord.sendMediaLink(channel, gif.url);
            await this.track(gif, "onsent");
            return { ok: true, value: undefined };
        } catch {
            return fail("send-failed", "Could not send the GIF to the active channel.");
        }
    }

    private async getCustomerId(apiKey: string): Promise<VesperGiphyResult<string>> {
        const inMemory = this.customerIdByKey.get(apiKey);
        if (inMemory) return { ok: true, value: inMemory };
        try {
            const stored = await this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.giphyCustomerId);
            if (typeof stored === "string" && stored && !stored.startsWith("vesper-")) {
                this.customerIdByKey.set(apiKey, stored);
                this.activeCustomerId = stored;
                return { ok: true, value: stored };
            }
        } catch {
            // A failed cache read is recoverable by asking GIPHY for a fresh ID.
        }

        let response;
        try {
            const params = new URLSearchParams({ api_key: apiKey });
            response = await this.options.http.get(GIPHY_BASE + "/randomid?" + params.toString(), {
                maxBytes: 64 * 1024,
                timeoutMs: 10_000
            });
        } catch {
            return fail("fetch-failed", "GIPHY could not issue an anonymous customer ID.");
        }
        if (response.status < 200 || response.status >= 300) {
            return fail("http-error", "GIPHY customer ID request failed (HTTP " + response.status + ").", response.status);
        }
        let payload: unknown;
        try {
            payload = JSON.parse(await response.body.text());
        } catch {
            return fail("invalid-payload", "GIPHY returned an invalid customer ID response.");
        }
        const data = isRecord(payload) && isRecord(payload.data) ? payload.data : null;
        const id = data && typeof data.random_id === "string" ? data.random_id : "";
        if (!id) return fail("invalid-payload", "GIPHY returned an invalid anonymous customer ID.");
        this.customerIdByKey.set(apiKey, id);
        this.activeCustomerId = id;
        await this.options.storage.set(VESPER_STORAGE_KEYS.giphyCustomerId, id).catch(() => {});
        return { ok: true, value: id };
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail<T = never>(code: VesperGiphyErrorCode, message: string, status?: number): VesperGiphyResult<T> {
    return { ok: false, error: { code, message, ...(status === undefined ? {} : { status }) } };
}
