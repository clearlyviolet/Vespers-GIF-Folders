import assert from "node:assert/strict";
import test from "node:test";

import {
    hasMediaOrShareDuplicate,
    hasShareUrlDuplicate,
    inspectVesperBackup,
    readImportedGif
} from "./library";
import {
    createFolder,
    deleteFolder,
    moveEntries,
    moveEntry,
    orderedFolderNames,
    renameFolder,
    reorderEntry,
    reorderFolders
} from "./folders";
import {
    DEFAULT_MAX_TOTAL_CACHE_BYTES,
    hashLegacyMediaUrl,
    hashMediaUrl,
    indexLegacyMediaUrls,
    isVesperMediaCacheEntry,
    parseCacheBudget,
    planMediaCacheEviction
} from "./media-cache";
import {
    getGiphyAnalyticsUrl,
    isGiphyShareUrl,
    readGiphyPage
} from "./giphy";
import {
    canDeleteLegacyCacheSource,
    createMigratedCacheMetadata,
    normalizeLegacyCacheMetadata,
    resolveLegacyCacheSource,
    splitLegacyDataUrl
} from "./media-cache-migration";

import { selectVesperLibrarySource, VESPER_STORAGE_KEYS } from "./persistence";
import { createVesperBackupEntry, createVesperBackupEnvelope, planVesperBackupFolderImport, VESPER_BACKUP_TYPE, VESPER_BACKUP_VERSION } from "./backup";

const gif = (id: string, shareSrc = `https://giphy.com/gifs/${id}`) => ({
    id,
    shareSrc,
    mediaSrc: `https://media.giphy.com/${id}.gif`,
    name: id,
    addedAt: 1
});

test("backup inspection tolerates old envelopes and skips malformed folders", () => {
    assert.deepEqual(inspectVesperBackup({
        folders: { A: [1, 2], Broken: null, B: [] },
        extra: true
    }), { folderNames: ["A", "B"], entryCount: 2 });
    assert.equal(inspectVesperBackup(null), null);
    assert.equal(inspectVesperBackup({ folders: [] }), null);
});

test("imported entries preserve legacy URL fields and reject invalid entries", () => {
    assert.deepEqual(readImportedGif(
        { originalSrc: "share", dataUrl: "data:image/gif;base64,AA==" },
        () => "fallback"
    ), {
        shareSrc: "share",
        mediaSrc: "share",
        name: "fallback",
        dataUrl: "data:image/gif;base64,AA=="
    });
    assert.equal(readImportedGif({ src: "legacy" }, () => "legacy-name")?.shareSrc, "legacy");
    assert.equal(readImportedGif({ mediaSrc: "orphan" }, () => "x"), null);
});

test("duplicate checks retain their different import semantics", () => {
    const entries = [{ shareSrc: "share", mediaSrc: "media" }];
    assert.equal(hasShareUrlDuplicate(entries, "share"), true);
    assert.equal(hasShareUrlDuplicate(entries, "media"), false);
    assert.equal(hasMediaOrShareDuplicate(entries, "other", "media"), true);
});

test("folder operations are immutable and preserve entry identity", () => {
    const original = { folders: { A: [gif("one")], B: [gif("two")] }, order: ["A", "B"] };
    const created = createFolder(original, " C ");
    assert.equal(created.changed, true);
    assert.deepEqual(created.state.order, ["A", "B", "C"]);
    assert.equal(Object.hasOwn(original.folders, "C"), false);

    const renamed = renameFolder(created.state, "C", "New");
    assert.deepEqual(renamed.state.order, ["A", "B", "New"]);
    assert.equal(renamed.state.folders.New.length, 0);

    const moved = moveEntry(original, "A", "B", "one");
    assert.equal(moved.changed, true);
    assert.equal(moved.state.folders.B[0].id, "one");
    assert.equal(original.folders.A.length, 1);

    const reordered = reorderEntry(original, "A", "one", "one");
    assert.equal(reordered.changed, false);
    const deleted = deleteFolder(original, "A");
    assert.deepEqual(deleted.removedMedia, [original.folders.A[0].mediaSrc]);
    assert.equal(original.folders.A.length, 1);
});

test("folder ordering and bulk moves handle missing IDs and duplicates", () => {
    const state = {
        folders: { A: [gif("one"), gif("two"), gif("three")], B: [gif("existing")] },
        order: ["B"]
    };
    assert.deepEqual(orderedFolderNames(state.folders, state.order), ["B", "A"]);
    const reordered = reorderFolders(state, "A", "B");
    assert.deepEqual(reordered.state.order, ["A", "B"]);

    const bulk = moveEntries(state, "A", "B", new Set(["one", "missing", "two"]));
    assert.equal(bulk.moved, 2);
    assert.equal(bulk.skipped, 1);
    assert.deepEqual(bulk.state.folders.A.map(entry => entry.id), ["three"]);
    assert.equal(state.folders.A.length, 3);
});

test("folder names cannot collide with object prototype properties", () => {
    const state = { folders: {}, order: [] };
    assert.equal(createFolder(state, "constructor").changed, true);
    assert.equal(createFolder(state, "__proto__").changed, true);
});

test("cache hashes, budget parsing, and metadata validation are stable", () => {
    assert.equal(hashMediaUrl("https://example.com/a"), hashMediaUrl("https://example.com/a"));
    assert.notEqual(hashMediaUrl("a"), hashMediaUrl("b"));
    assert.equal(hashLegacyMediaUrl("a"), "3t3a");
    assert.equal(parseCacheBudget("unlimited"), Number.POSITIVE_INFINITY);
    assert.equal(parseCacheBudget(0), DEFAULT_MAX_TOTAL_CACHE_BYTES);
    assert.equal(parseCacheBudget(100), 100 * 1024 * 1024);
    assert.equal(isVesperMediaCacheEntry({ cachedAt: 1, size: 0, mimeType: "image/gif" }), true);
    assert.equal(isVesperMediaCacheEntry({ cachedAt: 1, size: -1, mimeType: "image/gif" }), false);
});

test("cache eviction is oldest-first, skips pinned entries, and does not mutate", () => {
    const cache = {
        newer: { cachedAt: 2, size: 8, mimeType: "image/gif" },
        pinned: { cachedAt: 0, size: 100, mimeType: "image/gif", pinned: true as const },
        older: { cachedAt: 1, size: 8, mimeType: "image/gif" }
    };
    const result = planMediaCacheEviction(cache, 8);
    assert.deepEqual(result.evictedKeys, ["older"]);
    assert.equal(cache.older.size, 8);
    assert.equal(planMediaCacheEviction(cache, Number.POSITIVE_INFINITY).evictedKeys.length, 0);
});

test("legacy URL index refuses ambiguous hash collisions", () => {
    const urls = ["a", "a", "b"];
    const index = indexLegacyMediaUrls(urls);
    assert.equal(index.get(hashLegacyMediaUrl("a")), "a");
    const collision = indexLegacyMediaUrls(["aab", "abA"]);
    assert.equal(collision.get(hashLegacyMediaUrl("aab")), null);
});

test("GIPHY parsing tolerates malformed records and normalizes pagination", () => {
    const page = readGiphyPage({
        data: [{ id: "valid", title: "GIF" }, {}, null],
        pagination: { total_count: 1 }
    }, 4);
    assert.equal(page.items.length, 1);
    assert.equal(page.offset, 5);
    assert.equal(page.totalCount, 5);
    assert.equal(readGiphyPage(null, 3).offset, 3);
});

test("GIPHY URL validation rejects insecure and lookalike hosts", () => {
    assert.equal(isGiphyShareUrl("https://giphy.com/gifs/example"), true);
    assert.equal(isGiphyShareUrl("http://giphy.com/gifs/example"), false);
    assert.equal(isGiphyShareUrl("https://giphy.com.evil.test/gifs/example"), false);
    assert.equal(getGiphyAnalyticsUrl({
        id: "x",
        analytics: { onload: { url: "https://giphy.com/track" } }
    }, "onload"), "https://giphy.com/track");
    assert.equal(getGiphyAnalyticsUrl({
        id: "x",
        analytics: { onload: { url: "https://giphy.com.evil.test/track" } }
    }, "onload"), null);
});

test("legacy cache migration preserves flags and gates destructive cleanup", () => {
    assert.deepEqual(splitLegacyDataUrl("data:image/gif;base64,AA=="), {
        mimeType: "image/gif",
        base64: "AA=="
    });
    assert.equal(splitLegacyDataUrl("data:image/gif,AA=="), null);
    assert.deepEqual(normalizeLegacyCacheMetadata({ cachedAt: 10, loopsForever: false }, 99), {
        cachedAt: 10,
        loopsForever: false
    });
    assert.equal(createMigratedCacheMetadata({
        legacy: { loopsForever: false },
        size: 5,
        mimeType: "image/gif",
        fallbackCachedAt: 1,
        detectedLoopsForever: true
    })?.loopsForever, false);
    assert.equal(resolveLegacyCacheSource("key", new Map([["key", null]])), null);
    assert.equal(canDeleteLegacyCacheSource({
        writeSucceeded: true,
        readbackVerified: true,
        migrationStillCurrent: true,
        libraryLoaded: true
    }), true);
    assert.equal(canDeleteLegacyCacheSource({
        writeSucceeded: true,
        readbackVerified: false,
        migrationStillCurrent: true,
        libraryLoaded: true
    }), false);
});

test("persistence contract preserves existing keys and legacy source precedence", () => {
    assert.equal(VESPER_STORAGE_KEYS.library, "GifFolders_data_v3");
    assert.equal(VESPER_STORAGE_KEYS.legacyLibraryV2, "GifFolders_data_v2");
    assert.equal(VESPER_STORAGE_KEYS.legacyLibraryV1, "GifFolders_data");
    assert.equal(VESPER_STORAGE_KEYS.mediaCacheDataPrefix, "GifFolders_media_data_v2:");

    assert.equal(selectVesperLibrarySource({ A: [] }, { B: [] }, { C: [] }), "current");
    assert.equal(selectVesperLibrarySource({}, { B: [] }, { C: [] }), "defaults");
    assert.equal(selectVesperLibrarySource(undefined, { B: [] }, { C: [] }), "legacy-v2");
    assert.equal(selectVesperLibrarySource([], { B: [] }, { C: [] }), "defaults");
    assert.equal(selectVesperLibrarySource(null, {}, { C: ["https://example.com/a.gif"] }), "legacy-v1");
    assert.equal(selectVesperLibrarySource(undefined, {}, {}), "defaults");
});

test("backup construction preserves the v2 interchange format", () => {
    const source = gif("entry");
    const exported = createVesperBackupEntry(source, "data:image/gif;base64,AA==");
    assert.deepEqual(exported, {
        name: "entry",
        shareSrc: source.shareSrc,
        mediaSrc: source.mediaSrc,
        addedAt: source.addedAt,
        dataUrl: "data:image/gif;base64,AA=="
    });
    assert.equal("id" in exported, false);
    assert.equal(createVesperBackupEntry(source, "https://example.com/file.gif").dataUrl, undefined);

    const folders = { Favorites: [exported] };
    const envelope = createVesperBackupEnvelope(folders, 123);
    assert.equal(envelope.type, VESPER_BACKUP_TYPE);
    assert.equal(envelope.version, VESPER_BACKUP_VERSION);
    assert.equal(envelope.exportedAt, 123);
    assert.deepEqual(envelope.folders, folders);
    assert.notEqual(envelope.folders.Favorites, folders.Favorites);
    assert.equal(inspectVesperBackup(JSON.parse(JSON.stringify(envelope)))?.entryCount, 1);
    assert.throws(() => createVesperBackupEnvelope({}, Number.NaN), RangeError);

    const specialFolders = Object.create(null) as Record<string, typeof exported[]>;
    Object.defineProperty(specialFolders, "__proto__", { value: [exported], enumerable: true });
    const specialEnvelope = createVesperBackupEnvelope(specialFolders, 124);
    assert.equal(Object.hasOwn(specialEnvelope.folders, "__proto__"), true);
    assert.equal(specialEnvelope.folders["__proto__"].length, 1);
});

test("backup import planning regenerates IDs, timestamps entries, and skips folder duplicates", () => {
    const existing = [gif("already", "https://giphy.com/gifs/existing")];
    let id = 0;
    let timestamp = 40;
    const plan = planVesperBackupFolderImport(
        existing,
        [
            { shareSrc: "https://giphy.com/gifs/existing", name: "duplicate" },
            { originalSrc: "https://giphy.com/gifs/legacy", name: "legacy", dataUrl: "data:image/gif;base64,AA==" },
            { src: "https://giphy.com/gifs/legacy", name: "duplicate incoming" },
            { mediaSrc: "https://giphy.com/gifs/orphan" },
            null
        ],
        () => `new-${++id}`,
        () => "fallback",
        () => timestamp++
    );

    assert.equal(plan.skippedDuplicates, 2);
    assert.equal(plan.additions.length, 1);
    assert.deepEqual(plan.additions[0], {
        entry: {
            id: "new-1",
            shareSrc: "https://giphy.com/gifs/legacy",
            mediaSrc: "https://giphy.com/gifs/legacy",
            name: "legacy",
            addedAt: 40
        },
        dataUrl: "data:image/gif;base64,AA=="
    });
    assert.equal(existing.length, 1);
});
