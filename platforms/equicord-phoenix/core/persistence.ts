/**
 * Stable storage identifiers and host-independent library migration selection.
 *
 * These keys are copied from the Vencord-compatible implementation so a Phoenix
 * adapter can read the existing Vesper data without guessing or renaming it.
 * This module does not perform I/O and never deletes legacy records.
 */

export const VESPER_STORAGE_KEYS = {
    library: "GifFolders_data_v3",
    legacyLibraryV2: "GifFolders_data_v2",
    legacyLibraryV1: "GifFolders_data",
    folderOrder: "GifFolders_folder_order_v1",
    mediaCacheLegacyBlob: "GifFolders_media_cache_v2",
    mediaCacheLegacyEntryPrefix: "GifFolders_media_cache_entry_v1:",
    mediaCacheLegacyMetadataPrefix: "GifFolders_media_meta_v1:",
    mediaCacheLegacyDataPrefix: "GifFolders_media_data_v1:",
    mediaCacheMetadataPrefix: "GifFolders_media_meta_v2:",
    mediaCacheDataPrefix: "GifFolders_media_data_v2:",
    rememberedWidth: "GifFolders_remembered_width_v1",
    rememberedHeight: "GifFolders_remembered_height_v1",
    rememberedGridContentHeight: "GifFolders_remembered_grid_content_height_v1",
    rememberedFolder: "GifFolders_remembered_folder_v1",
    giphyCustomerId: "GifFolders_giphy_customer_id_v1"
} as const;

export type VesperLibrarySource = "current" | "legacy-v2" | "legacy-v1" | "defaults";

function hasEnumerableEntries(value: unknown): boolean {
    return value !== null
        && (typeof value === "object" || typeof value === "function")
        && Object.keys(value).length > 0;
}

/**
 * Mirrors the existing loader's precedence:
 * 1. Any truthy current record wins, even when it is an empty object.
 * 2. Otherwise, a non-empty v2 record is preferred.
 * 3. Otherwise, a non-empty v1 URL-array record is used.
 * 4. Otherwise, the host initializes the default folders.
 *
 * Selection is deliberately separate from parsing, persistence, and deletion.
 */
export function selectVesperLibrarySource(
    current: unknown,
    legacyV2: unknown,
    legacyV1: unknown
): VesperLibrarySource {
    if (current) return "current";
    if (hasEnumerableEntries(legacyV2)) return "legacy-v2";
    if (hasEnumerableEntries(legacyV1)) return "legacy-v1";
    return "defaults";
}
