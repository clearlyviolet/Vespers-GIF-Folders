/**
 * Host-independent GIPHY response helpers.
 *
 * Network requests, API-key storage, cancellation, analytics delivery, and chat
 * sending remain responsibilities of the host adapter.
 */

export interface VesperGiphyImage {
    url?: string;
    mp4?: string;
    webp?: string;
}

export interface VesperGiphyGif {
    id: string;
    url?: string;
    title?: string;
    source?: string;
    source_tld?: string;
    user?: {
        username?: string;
        profile_url?: string;
        display_name?: string;
    };
    images?: {
        fixed_height_small?: VesperGiphyImage;
        fixed_height?: VesperGiphyImage;
    };
    analytics?: {
        onload?: { url?: string };
        onclick?: { url?: string };
        onsent?: { url?: string };
    };
}

export interface VesperGiphyPage {
    items: VesperGiphyGif[];
    totalCount: number;
    offset: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readImage(value: unknown): VesperGiphyImage | undefined {
    if (!isRecord(value)) return undefined;
    const image: VesperGiphyImage = {};
    if (typeof value.url === "string") image.url = value.url;
    if (typeof value.mp4 === "string") image.mp4 = value.mp4;
    if (typeof value.webp === "string") image.webp = value.webp;
    return Object.keys(image).length ? image : undefined;
}

function readAnalytics(value: unknown): VesperGiphyGif["analytics"] {
    if (!isRecord(value)) return undefined;
    const result: NonNullable<VesperGiphyGif["analytics"]> = {};
    for (const action of ["onload", "onclick", "onsent"] as const) {
        const item = value[action];
        if (isRecord(item) && typeof item.url === "string") result[action] = { url: item.url };
    }
    return Object.keys(result).length ? result : undefined;
}

function readGif(value: unknown): VesperGiphyGif | null {
    if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
    const gif: VesperGiphyGif = { id: value.id };
    for (const key of ["url", "title", "source", "source_tld"] as const) {
        if (typeof value[key] === "string") gif[key] = value[key] as never;
    }

    if (isRecord(value.user)) {
        const user: NonNullable<VesperGiphyGif["user"]> = {};
        for (const key of ["username", "profile_url", "display_name"] as const) {
            if (typeof value.user[key] === "string") user[key] = value.user[key] as never;
        }
        if (Object.keys(user).length) gif.user = user;
    }

    if (isRecord(value.images)) {
        const small = readImage(value.images.fixed_height_small);
        const full = readImage(value.images.fixed_height);
        if (small || full) {
            gif.images = {
                ...(small ? { fixed_height_small: small } : {}),
                ...(full ? { fixed_height: full } : {})
            };
        }
    }

    const analytics = readAnalytics(value.analytics);
    if (analytics) gif.analytics = analytics;
    return gif;
}

/** Parse GIPHY's page payload while ignoring malformed result records. */
export function readGiphyPage(value: unknown, requestedOffset: number): VesperGiphyPage {
    if (!isRecord(value)) return { items: [], totalCount: Math.max(0, requestedOffset), offset: Math.max(0, requestedOffset) };

    const items = Array.isArray(value.data)
        ? value.data.map(readGif).filter((gif): gif is VesperGiphyGif => gif !== null)
        : [];
    const offset = Math.max(0, requestedOffset) + items.length;
    const pagination = isRecord(value.pagination) ? value.pagination : {};
    const reportedTotal = typeof pagination.total_count === "number" && Number.isFinite(pagination.total_count)
        ? Math.max(0, pagination.total_count)
        : 0;

    return {
        items,
        totalCount: Math.max(reportedTotal, offset),
        offset
    };
}

/** Only allow canonical GIPHY share links to be sent to chat. */
export function isGiphyShareUrl(value: unknown): value is string {
    if (typeof value !== "string") return false;
    try {
        const url = new URL(value);
        return url.protocol === "https:"
            && (url.hostname === "giphy.com" || url.hostname === "www.giphy.com");
    } catch {
        return false;
    }
}

/** Analytics links must stay on HTTPS GIPHY hosts; callers still deliver them best-effort. */
export function getGiphyAnalyticsUrl(
    gif: VesperGiphyGif,
    action: "onload" | "onclick" | "onsent"
): string | null {
    const value = gif.analytics?.[action]?.url;
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        const isGiphyHost = url.hostname === "giphy.com" || url.hostname.endsWith(".giphy.com");
        return url.protocol === "https:" && isGiphyHost ? url.toString() : null;
    } catch {
        return null;
    }
}
