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
    planLegacyCacheIndexMigration,
    estimateBase64ByteLength,
    inspectLegacyDataUrl,
    planLegacyBlobMigration,
    splitLegacyDataUrl
} from "./media-cache-migration";

import { selectVesperLibrarySource, VESPER_STORAGE_KEYS } from "./persistence";
import { runLegacyCacheMigration } from "./media-cache-migration-runner";
import { createVesperLegacyCacheMigration } from "./media-cache-migration-adapter";
import { createVesperLegacyBlobCacheMigration } from "./media-cache-migration-blob-adapter";
import { VesperMediaCacheService } from "./media-cache-service";
import { VesperLibraryService } from "./library-service";
import { VesperBackupService } from "./backup-service";
import { VesperGiphyService } from "./giphy-service";
import { normalizeVesperSettings, DEFAULT_VESPER_SETTINGS, type VesperSettings } from "./settings";
import { VesperRuntime } from "./runtime";
import { runVesperLegacyCacheMigrations } from "./legacy-cache-migration-service";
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

function byteChunkStream(value: string, chunkSize: number): ReadableStream<Uint8Array> {
    const bytes = new TextEncoder().encode(value);
    let offset = 0;
    return new ReadableStream<Uint8Array>({
        pull(controller) {
            if (offset >= bytes.length) {
                controller.close();
                return;
            }
            const end = Math.min(offset + chunkSize, bytes.length);
            controller.enqueue(bytes.slice(offset, end));
            offset = end;
        }
    });
}

test("JSON stream reader parses values split across single-byte UTF-8 chunks", async () => {
    const { JsonStreamReader } = await import("./json-stream.js");
    const reader = new JsonStreamReader(byteChunkStream('  {"text":"Violet Ã°Å¸Å’â„¢ \\"quoted\\"","items":[1,true,null,{"x":"ÃƒÂ§"}]}  ', 1));
    await reader.expect("{");
    assert.equal(JSON.parse(await reader.readValueRaw()), "text");
    await reader.expect(":");
    assert.equal(JSON.parse(await reader.readValueRaw()), 'Violet Ã°Å¸Å’â„¢ "quoted"');
    await reader.expect(",");
    assert.equal(JSON.parse(await reader.readValueRaw()), "items");
    await reader.expect(":");
    assert.deepEqual(JSON.parse(await reader.readValueRaw()), [1, true, null, { x: "ÃƒÂ§" }]);
    await reader.expect("}");
    assert.equal(await reader.peek(), "");
    await reader.cancel();
});

test("JSON stream reader preserves delimiters inside strings and nested composites", async () => {
    const { JsonStreamReader } = await import("./json-stream.js");
    const raw = `{"nested":[{"value":"}, ]"},[1,2,3]],"tail":false}`;
    const reader = new JsonStreamReader(byteChunkStream(raw, 3));
    assert.deepEqual(JSON.parse(await reader.readValueRaw()), JSON.parse(raw));
    assert.equal(await reader.peek(), "");
    await reader.cancel();
});

test("JSON stream reader reads primitive values at EOF and separates following tokens", async () => {
    const { JsonStreamReader } = await import("./json-stream.js");
    const reader = new JsonStreamReader(byteChunkStream('true, -12.5e+2 ]', 2));
    assert.equal(JSON.parse(await reader.readValueRaw()), true);
    await reader.expect(",");
    assert.equal(JSON.parse(await reader.readValueRaw()), -1250);
    await reader.expect("]");
    assert.equal(await reader.peek(), "");
    await reader.cancel();

    const eofReader = new JsonStreamReader(byteChunkStream("false", 1));
    assert.equal(JSON.parse(await eofReader.readValueRaw()), false);
    assert.equal(await eofReader.peek(), "");
    await eofReader.cancel();
});

test("JSON stream reader rejects malformed, empty, and unterminated values", async () => {
    const { JsonStreamReader } = await import("./json-stream.js");
    const mismatched = new JsonStreamReader(byteChunkStream("{]", 1));
    await assert.rejects(() => mismatched.readValueRaw(), /Mismatched JSON brackets/);
    await mismatched.cancel();

    const unterminated = new JsonStreamReader(byteChunkStream('"unfinished', 2));
    await assert.rejects(() => unterminated.readValueRaw(), /Unterminated JSON string/);
    await unterminated.cancel();

    const empty = new JsonStreamReader(byteChunkStream(",", 1));
    await assert.rejects(() => empty.readValueRaw(), /Expected JSON value/);
    await empty.cancel();
});

test("streaming backup parser emits entries incrementally and skips unknown legacy fields", async () => {
    const { readVesperBackupStream } = await import("./backup-stream.js");
    const folders: string[] = [];
    const entries: Array<[string, unknown]> = [];
    const json = '{"type":"GifFoldersExport","extra":{"large":[1,2,3]},"folders":{"A":[{"shareSrc":"a"},null],"Skip":null,"B":[]}}';
    const result = await readVesperBackupStream(byteChunkStream(json, 2), {
        onFolder: name => { folders.push(name); },
        onEntry: (folder, entry) => { entries.push([folder, entry]); }
    });
    assert.deepEqual(result, { folderCount: 2, entryCount: 2 });
    assert.deepEqual(folders, ["A", "B"]);
    assert.deepEqual(entries, [["A", { shareSrc: "a" }], ["A", null]]);
});

test("streaming backup parser rejects duplicate or missing folders and trailing content", async () => {
    const { readVesperBackupStream } = await import("./backup-stream.js");
    const handlers = { onEntry: () => undefined };
    await assert.rejects(
        () => readVesperBackupStream(byteChunkStream('{"folders":{},"folders":{}}', 4), handlers),
        /Duplicate folders property/
    );
    await assert.rejects(
        () => readVesperBackupStream(byteChunkStream('{"type":"backup"}', 4), handlers),
        /Missing folders property/
    );
    await assert.rejects(
        () => readVesperBackupStream(byteChunkStream('{"folders":{}} true', 4), handlers),
        /Unexpected content after JSON export/
    );
});

test("streaming backup parser propagates handler failures without hiding partial progress", async () => {
    const { readVesperBackupStream } = await import("./backup-stream.js");
    const seen: unknown[] = [];
    await assert.rejects(
        () => readVesperBackupStream(byteChunkStream('{"folders":{"A":[1,2,3]}}', 1), {
            onEntry: (_folder, entry) => {
                seen.push(entry);
                if (entry === 2) throw new Error("host write failed");
            }
        }),
        /host write failed/
    );
    assert.deepEqual(seen, [1, 2]);
});


test("streaming backup import plans entries incrementally with folder-local deduplication", async () => {
    const { planVesperBackupStreamImport } = await import("./backup-stream-import.js");
    const existing = Object.fromEntries([
        ["A", [{ id: "old", shareSrc: "same", mediaSrc: "same", name: "old", addedAt: 1 }]]
    ]);
    let id = 0;
    let timestamp = 100;
    const json = JSON.stringify({
        type: "GifFoldersExport",
        folders: {
            A: [
                { shareSrc: "same", mediaSrc: "same" },
                { originalSrc: "legacy", name: "Legacy", dataUrl: "data:image/gif;base64,R0lGODlh" },
                { shareSrc: "legacy" },
                { src: "new-url" },
                { invalid: true }
            ],
            Empty: []
        }
    });
    const plan = await planVesperBackupStreamImport(byteChunkStream(json, 5), {
        existingFolders: existing,
        createId: () => "new-" + (++id),
        fallbackName: share => "fallback:" + share,
        now: () => timestamp++
    });

    assert.deepEqual(plan.folderCount, 2);
    assert.equal(plan.entryCount, 5);
    assert.equal(plan.importedCount, 2);
    assert.equal(plan.skippedDuplicates, 2);
    assert.deepEqual(Object.keys(plan.folders), ["A", "Empty"]);
    assert.deepEqual(plan.folders.Empty, []);
    assert.deepEqual(plan.folders.A.map(item => item.entry.shareSrc), ["legacy", "new-url"]);
    assert.deepEqual(plan.folders.A.map(item => item.entry.id), ["new-1", "new-2"]);
    assert.deepEqual(plan.folders.A.map(item => item.entry.addedAt), [100, 101]);
    assert.equal(plan.folders.A[0].dataUrl, "data:image/gif;base64,R0lGODlh");
    assert.equal(plan.folders.A[0].entry.name, "Legacy");
    assert.equal(plan.folders.A[1].entry.name, "fallback:new-url");
    assert.equal(existing.A.length, 1);
});

test("streaming backup import safely supports special object-property folder names", async () => {
    const { planVesperBackupStreamImport } = await import("./backup-stream-import.js");
    const existing = Object.fromEntries([
        ["constructor", []],
        ["__proto__", []]
    ]);
    const plan = await planVesperBackupStreamImport(
        byteChunkStream('{"folders":{"constructor":[{"shareSrc":"c"}],"__proto__":[{"shareSrc":"p"}]}}', 2),
        {
            existingFolders: existing,
            createId: () => "id",
            fallbackName: () => "unnamed",
            now: () => 1
        }
    );
    assert.deepEqual(Object.keys(plan.folders), ["constructor", "__proto__"]);
    assert.equal(plan.importedCount, 2);
});

test("streaming backup import exposes accepted entries when a later parse error interrupts the file", async () => {
    const { planVesperBackupStreamImport } = await import("./backup-stream-import.js");
    const malformed = '{"folders":{"A":[{"shareSrc":"kept"},{"shareSrc":]}}';
    const plan = await planVesperBackupStreamImport(byteChunkStream(malformed, 4), {
        existingFolders: {},
        createId: () => "partial-id",
        fallbackName: () => "fallback",
        now: () => 50
    });
    assert.equal(plan.complete, false);
    assert.match(String(plan.error), /Expected JSON value|Unexpected end|Mismatched/);
    assert.equal(plan.folderCount, 1);
    assert.equal(plan.entryCount, 1);
    assert.equal(plan.importedCount, 1);
    assert.equal(plan.folders.A[0].entry.shareSrc, "kept");
});

test("streaming backup export preserves v2 shape, folder order, and embedded-media stats", async () => {
    const { createVesperBackupJsonStream } = await import("./backup-stream-export.js");
    const folders = Object.fromEntries([
        ["__proto__", [
            { name: "One", shareSrc: "https://example.com/1", mediaSrc: "https://cdn.example.com/1.gif", addedAt: 10 },
            { name: "Two", shareSrc: "https://example.com/2", mediaSrc: "https://cdn.example.com/2.gif", addedAt: 20 }
        ]],
        ["Empty", []]
    ]);
    const progress: number[] = [];
    let completed: unknown;
    const stream = createVesperBackupJsonStream({
        folders,
        exportedAt: 123,
        getDataUrl: async entry => entry.name === "One" ? "data:image/gif;base64,R0lGODlh" : undefined,
        onProgress: done => progress.push(done),
        onComplete: stats => { completed = stats; }
    });
    const chunks: string[] = [];
    for await (const chunk of stream.chunks) chunks.push(chunk);

    const parsed = JSON.parse(chunks.join(""));
    assert.equal(parsed.type, "GifFoldersExport");
    assert.equal(parsed.version, 2);
    assert.equal(parsed.exportedAt, 123);
    assert.deepEqual(Object.keys(parsed.folders), ["__proto__", "Empty"]);
    assert.equal(parsed.folders.__proto__[0].dataUrl, "data:image/gif;base64,R0lGODlh");
    assert.equal("dataUrl" in parsed.folders.__proto__[1], false);
    assert.deepEqual(parsed.folders.Empty, []);
    assert.deepEqual(progress, [1, 2]);
    assert.deepEqual(stream.getStats(), { embedded: 1, linkOnly: 1, total: 2 });
    assert.deepEqual(completed, { embedded: 1, linkOnly: 1, total: 2 });
    assert.ok(chunks.length > 5);
});

test("streaming backup export rejects invalid timestamps and propagates media callback errors", async () => {
    const { createVesperBackupJsonStream } = await import("./backup-stream-export.js");
    assert.throws(() => createVesperBackupJsonStream({ folders: {}, exportedAt: -1 }), /timestamp/);
    const stream = createVesperBackupJsonStream({
        folders: { A: [{ name: "One", shareSrc: "share", mediaSrc: "media", addedAt: 1 }] },
        exportedAt: 1,
        getDataUrl: async () => { throw new Error("cache read failed"); }
    });
    await assert.rejects(async () => {
        for await (const _chunk of stream.chunks) { /* consume */ }
    }, /cache read failed/);
});


test("legacy cache index planning preserves collision and cleanup rules", () => {
    const source = "https://media.example/legacy.gif";
    const convertedSource = "https://media.example/already-converted.gif";
    const plan = planLegacyCacheIndexMigration({
        metadataIds: ["paired", "converted", "orphan-meta"],
        dataIds: ["paired", "converted", "orphan-data"],
        dataUrlIds: ["paired", "ambiguous"],
        sourceByOldKey: new Map([
            ["paired", source],
            ["converted", convertedSource],
            ["ambiguous", null]
        ]),
        currentCacheKeys: new Set([hashMediaUrl(convertedSource)]),
        foldersLoaded: true,
        metadataPrefix: "meta:",
        dataPrefix: "data:",
        dataUrlPrefix: "url:",
        hashCurrent: hashMediaUrl
    });

    assert.deepEqual(plan.pending, [{
        oldKey: "paired",
        kinds: ["v1", "dataurl"],
        key: hashMediaUrl(source),
        src: source
    }]);
    assert.deepEqual(plan.orphanedV1Ids, ["orphan-meta", "orphan-data"]);
    assert.deepEqual(plan.removableRecordKeys.sort(), [
        "meta:converted", "data:converted", "meta:orphan-data",
        "data:orphan-data", "meta:orphan-meta", "data:orphan-meta", "url:ambiguous"
    ].sort());
});

test("legacy cache index planning retains unreferenced data until library load", () => {
    const plan = planLegacyCacheIndexMigration({
        metadataIds: ["half"],
        dataIds: [],
        dataUrlIds: ["unused"],
        sourceByOldKey: new Map([["unused", null]]),
        currentCacheKeys: new Set(),
        foldersLoaded: false,
        metadataPrefix: "meta:",
        dataPrefix: "data:",
        dataUrlPrefix: "url:",
        hashCurrent: hashMediaUrl
    });

    assert.deepEqual(plan.pending, []);
    assert.deepEqual(plan.orphanedV1Ids, ["half"]);
    assert.deepEqual(plan.removableRecordKeys, []);
});


test("base64 size inspection validates payloads before decoding", () => {
    assert.equal(estimateBase64ByteLength("AQID"), 3);
    assert.equal(estimateBase64ByteLength("AQI="), 2);
    assert.equal(estimateBase64ByteLength("AQ=="), 1);
    assert.equal(estimateBase64ByteLength("AQI"), 2);
    assert.equal(estimateBase64ByteLength("A Q I D\n"), 3);
    assert.equal(estimateBase64ByteLength(""), null);
    assert.equal(estimateBase64ByteLength("A"), null);
    assert.equal(estimateBase64ByteLength("AQ="), null);
    assert.equal(estimateBase64ByteLength("AQI=="), null);
    assert.equal(estimateBase64ByteLength("AQ==AA"), null);
    assert.equal(estimateBase64ByteLength("%%%"), null);
    assert.equal(estimateBase64ByteLength(null), null);
});

test("legacy data URL inspection enforces the byte limit before host decoding", () => {
    assert.deepEqual(inspectLegacyDataUrl("data:image/gif;base64,AQID", 3), {
        mimeType: "image/gif", base64: "AQID", decodedSize: 3
    });
    assert.equal(inspectLegacyDataUrl("data:image/gif;base64,AQID", 2), null);
    assert.equal(inspectLegacyDataUrl("data:;base64,AQ==", 1)?.mimeType, "application/octet-stream");
    assert.equal(inspectLegacyDataUrl("data:image/gif;base64,AQ=@", 20), null);
    assert.equal(inspectLegacyDataUrl("not a data url", 20), null);
});

test("oldest single-blob cache planning rejects ambiguous sources and preserves current copies", () => {
    const keepSource = "https://media.example/keep.gif";
    const currentSource = "https://media.example/current.gif";
    const plan = planLegacyBlobMigration({
        migrate: { dataUrl: "data:image/gif;base64,AQ==" },
        ambiguous: { dataUrl: "data:image/gif;base64,Ag==" },
        current: { dataUrl: "data:image/gif;base64,Aw==" },
        unused: { dataUrl: "data:image/gif;base64,BA==" }
    }, new Map([
        ["migrate", keepSource],
        ["ambiguous", null],
        ["current", currentSource]
    ]), new Set([hashMediaUrl(currentSource)]));

    assert.deepEqual(plan.candidates, [{
        oldKey: "migrate", key: hashMediaUrl(keepSource), src: keepSource,
        value: { dataUrl: "data:image/gif;base64,AQ==" }
    }]);
    assert.deepEqual(plan.skippedUnmatchedOrAmbiguous, ["ambiguous", "unused"]);
    assert.deepEqual(plan.skippedAlreadyConverted, ["current"]);
});


test("legacy cache migration runner verifies writes before deleting old records", async () => {
    const deleted: string[][] = [];
    const written: Array<{ key: string; metadata: { cachedAt: number; size: number; mimeType: string; loopsForever?: boolean; src?: string }; }> = [];
    let detectionCalls = 0;
    const result = await runLegacyCacheMigration([{
        key: "new-key", src: "https://media.example/legacy.gif",
        legacyRecordKeys: ["old:meta", "old:data"],
        read: async () => ({ blob: new Blob(["gif-bytes"], { type: "image/gif" }), mimeType: "image/gif", cachedAt: 12, loopsForever: false })
    }], {
        now: () => 99,
        isRunCurrent: () => true,
        isLibraryLoaded: () => true,
        writeCurrent: async (key, metadata) => { written.push({ key, metadata }); return true; },
        deleteLegacy: async keys => { deleted.push([...keys]); },
        detectLoopsForever: async () => { detectionCalls++; return true; }
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.writeFailed, false);
    assert.deepEqual(written, [{
        key: "new-key", metadata: {
            cachedAt: 12, size: 9, mimeType: "image/gif", loopsForever: false,
            src: "https://media.example/legacy.gif"
        }
    }]);
    assert.deepEqual(deleted, [["old:meta", "old:data"]]);
    assert.equal(detectionCalls, 0);
});

test("legacy cache migration runner defers deletion until the library is loaded", async () => {
    const deleted: string[][] = [];
    const result = await runLegacyCacheMigration([{
        key: "new-key", src: "https://media.example/legacy.gif", legacyRecordKeys: ["old"],
        read: async () => ({ blob: new Blob(["gif"]), mimeType: "image/gif" })
    }], {
        now: () => 100,
        isRunCurrent: () => true,
        isLibraryLoaded: () => false,
        writeCurrent: async () => true,
        deleteLegacy: async keys => { deleted.push([...keys]); },
        detectLoopsForever: async () => false
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.cleanupDeferred, 1);
    assert.deepEqual(deleted, []);
});

test("legacy cache migration runner stops after a destination write failure", async () => {
    let reads = 0;
    let deletions = 0;
    const items = ["first", "second"].map(key => ({
        key, src: "https://media.example/" + key + ".gif", legacyRecordKeys: ["old:" + key],
        read: async () => { reads++; return { blob: new Blob(["gif"]), mimeType: "image/gif" }; }
    }));
    const result = await runLegacyCacheMigration(items, {
        now: () => 100,
        isRunCurrent: () => true,
        isLibraryLoaded: () => true,
        writeCurrent: async () => false,
        deleteLegacy: async () => { deletions++; }
    });

    assert.equal(result.writeFailed, true);
    assert.equal(result.stoppedBecause, "write-failed");
    assert.equal(result.migrated, 0);
    assert.equal(reads, 1);
    assert.equal(deletions, 0);
});

test("legacy cache migration runner skips unreadable sources without deleting them", async () => {
    const deleted: string[][] = [];
    let writes = 0;
    const result = await runLegacyCacheMigration([
        { key: "broken", src: "https://media.example/broken.gif", legacyRecordKeys: ["old:broken"], read: async () => "error" },
        { key: "valid", src: "https://media.example/valid.gif", legacyRecordKeys: ["old:valid"], read: async () => ({ blob: new Blob(["gif"]), mimeType: "image/gif" }) }
    ], {
        now: () => 100,
        isRunCurrent: () => true,
        isLibraryLoaded: () => true,
        writeCurrent: async () => { writes++; return true; },
        deleteLegacy: async keys => { deleted.push([...keys]); },
        detectLoopsForever: async () => false
    });

    assert.equal(result.unreadable, 1);
    assert.equal(result.migrated, 1);
    assert.equal(writes, 1);
    assert.deepEqual(deleted, [["old:valid"]]);
});


test("legacy cache migration runner preserves old records when its run becomes stale", async () => {
    let currentChecks = 0;
    let deleted = false;
    let detected: boolean | undefined;
    const result = await runLegacyCacheMigration([{
        key: "new-key", src: "https://media.example/legacy.gif", legacyRecordKeys: ["old"],
        read: async () => ({ blob: new Blob(["gif"]), mimeType: "image/gif" })
    }], {
        now: () => 100,
        isRunCurrent: () => ++currentChecks === 1,
        isLibraryLoaded: () => true,
        writeCurrent: async (_key, metadata) => { detected = metadata.loopsForever; return true; },
        deleteLegacy: async () => { deleted = true; },
        detectLoopsForever: async () => true
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.cleanupDeferred, 1);
    assert.equal(detected, true);
    assert.equal(deleted, false);
});

test("legacy cache migration runner reports cleanup failures without losing the verified copy", async () => {
    const result = await runLegacyCacheMigration([{
        key: "new-key", src: "https://media.example/legacy.gif", legacyRecordKeys: ["old"],
        read: async () => ({ blob: new Blob(["gif"]), mimeType: "image/png" })
    }], {
        now: () => 100,
        isRunCurrent: () => true,
        isLibraryLoaded: () => true,
        writeCurrent: async () => true,
        deleteLegacy: async () => { throw new Error("legacy delete failed"); }
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.cleanupFailed, 1);
    assert.equal(result.writeFailed, false);
});

test("legacy cache adapter migrates v1 blobs and removes old keys only after byte verification", async () => {
    const values = new Map<string, unknown>([
        [VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + "old", { cachedAt: 7, mimeType: "image/gif", loopsForever: false }],
        [VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + "old", new Blob(["legacy-gif"], { type: "image/gif" })]
    ]);
    const mediaValues = new Map<string, Blob>();
    const deleted: string[] = [];
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { deleted.push(key); values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const migration = createVesperLegacyCacheMigration([{
        oldKey: "old", kinds: ["v1"], key: "current-key", src: "https://media.example/old.gif"
    }], {
        storage, media, decodeDataUrl: () => { throw new Error("not needed"); },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.migrated, 1);
    assert.equal(values.has(VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + "old"), false);
    assert.equal(values.has(VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + "old"), false);
    assert.equal((await media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + "current-key"))?.size, 10);
    assert.deepEqual(deleted.sort(), [
        VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + "old",
        VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + "old"
    ].sort());
});

test("legacy cache adapter preserves data-url records when destination verification fails", async () => {
    const oldKey = VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix + "old";
    let mediaReads = 0;
    const values = new Map<string, unknown>([[oldKey, {
        dataUrl: "data:image/gif;base64,AQID", cachedAt: 22, loopsForever: true
    }]]);
    const mediaValues = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (_key: string) => ++mediaReads === 1 ? undefined : new Blob(["wrong-bytes"], { type: "image/gif" }),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const migration = createVesperLegacyCacheMigration([{
        oldKey: "old", kinds: ["dataurl"], key: "current-key", src: "https://media.example/old.gif"
    }], {
        storage, media, decodeDataUrl: () => new Blob(["decoded"], { type: "image/gif" }),
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.writeFailed, true);
    assert.equal(values.has(oldKey), true);
    assert.equal(mediaValues.size, 0);
});

test("legacy cache adapter refuses to overwrite a current record created after planning", async () => {
    const oldKey = VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix + "race";
    const values = new Map<string, unknown>([[oldKey, {
        dataUrl: "data:image/gif;base64,AQ==", cachedAt: 1
    }]]);
    let deletes = 0;
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { deletes++; values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async () => new Blob(["already-current"], { type: "image/gif" }),
        set: async () => { throw new Error("must not overwrite"); },
        delete: async () => { throw new Error("must not delete"); }
    };
    const migration = createVesperLegacyCacheMigration([{
        oldKey: "race", kinds: ["dataurl"], key: "race-key", src: "https://media.example/race.gif"
    }], {
        storage, media, decodeDataUrl: () => new Blob(["legacy"], { type: "image/gif" }),
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.writeFailed, true);
    assert.equal(values.has(oldKey), true);
    assert.equal(deletes, 0);
});

test("monolithic legacy cache adapter migrates all planned entries before deleting the shared source", async () => {
    const legacyKey = VESPER_STORAGE_KEYS.mediaCacheLegacyBlob;
    const values = new Map<string, unknown>([[legacyKey, { keep: true }]]);
    const mediaValues = new Map<string, Blob>();
    const deleted: string[] = [];
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { deleted.push(key); values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const candidates = [
        { oldKey: "first", key: "first-new", src: "https://media.example/first.gif", value: { dataUrl: "data:image/gif;base64,AQID", cachedAt: 12, loopsForever: false } },
        { oldKey: "second", key: "second-new", src: "https://media.example/second.gif", value: { dataUrl: "data:image/webp;base64,BAUG", cachedAt: 13, loopsForever: true } }
    ];
    const migration = createVesperLegacyBlobCacheMigration(candidates, {
        storage, media,
        decodeDataUrl: value => new Blob([Uint8Array.from(atob(value.split(",")[1]), c => c.charCodeAt(0))], { type: value.slice(5, value.indexOf(";")) }),
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.migrated, 2);
    assert.equal(result.writeFailed, false);
    assert.equal(values.has(legacyKey), false);
    assert.deepEqual(deleted, [legacyKey]);
    assert.equal((await media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + "first-new"))?.size, 3);
    assert.equal((values.get(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + "first-new") as { cachedAt: number; loopsForever: boolean }).cachedAt, 12);
    assert.equal((values.get(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + "first-new") as { cachedAt: number; loopsForever: boolean }).loopsForever, false);
});

test("monolithic legacy cache adapter retains the shared source after any destination write failure", async () => {
    const legacyKey = VESPER_STORAGE_KEYS.mediaCacheLegacyBlob;
    const values = new Map<string, unknown>([[legacyKey, { old: true }]]);
    const mediaValues = new Map<string, Blob>();
    let writes = 0;
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { if (++writes === 2) throw new Error("quota"); mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const candidates = ["one", "two"].map(id => ({
        oldKey: id, key: id, src: "https://media.example/" + id + ".gif",
        value: { dataUrl: "data:image/gif;base64,AQID", cachedAt: 1 }
    }));
    const migration = createVesperLegacyBlobCacheMigration(candidates, {
        storage, media, decodeDataUrl: () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/gif" }),
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.migrated, 1);
    assert.equal(result.writeFailed, true);
    assert.equal(values.has(legacyKey), true);
});

test("monolithic legacy cache adapter defers shared-source cleanup until the library is loaded", async () => {
    const legacyKey = VESPER_STORAGE_KEYS.mediaCacheLegacyBlob;
    const values = new Map<string, unknown>([[legacyKey, { old: true }]]);
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const mediaValues = new Map<string, Blob>();
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const migration = createVesperLegacyBlobCacheMigration([{
        oldKey: "one", key: "one-new", src: "https://media.example/one.gif",
        value: { dataUrl: "data:image/gif;base64,AQID" }
    }], {
        storage, media, decodeDataUrl: () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/gif" }),
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => false
    });
    const result = await migration.run();
    assert.equal(result.migrated, 1);
    assert.equal(result.cleanupDeferred, 1);
    assert.equal(values.has(legacyKey), true);
});

test("monolithic legacy cache adapter retains the shared source when a candidate is malformed or oversized", async () => {
    const legacyKey = VESPER_STORAGE_KEYS.mediaCacheLegacyBlob;
    const values = new Map<string, unknown>([[legacyKey, { old: true }]]);
    let decodeCalls = 0;
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const mediaValues = new Map<string, Blob>();
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    const migration = createVesperLegacyBlobCacheMigration([{
        oldKey: "bad", key: "bad-new", src: "https://media.example/bad.gif",
        value: { dataUrl: "data:image/gif;base64,AQ$=" }
    }], {
        storage, media, decodeDataUrl: () => { decodeCalls++; return new Blob(["should not decode"]); },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true
    });
    const result = await migration.run();
    assert.equal(result.unreadable, 1);
    assert.equal(result.cleanupDeferred, 1);
    assert.equal(decodeCalls, 0);
    assert.equal(values.has(legacyKey), true);
});

function createMediaCacheHarness(budgetMiB: unknown = 10) {
    const values = new Map<string, unknown>();
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    const service = new VesperMediaCacheService({ storage, media, now: () => 500, budgetMiB });
    return { service, values, blobs, storage, media };
}

test("media cache service stores, verifies, lists, and reads on demand", async () => {
    const { service, values, blobs } = createMediaCacheHarness();
    const src = "https://media.example/one.gif";
    const blob = new Blob(["first-gif"], { type: "image/gif" });
    const stored = await service.put(src, blob, { loopsForever: true });
    assert.equal(stored.ok, true);
    if (!stored.ok) return;
    assert.equal(stored.metadata.size, blob.size);
    assert.equal(stored.metadata.loopsForever, true);
    assert.equal((await service.list()).length, 1);
    const loaded = await service.get(src);
    assert.equal(loaded?.blob.size, blob.size);
    assert.equal(loaded?.blob.type, "image/gif");
    assert.equal(loaded?.metadata.cachedAt, 500);
    assert.equal(blobs.size, 1);
    assert.equal(values.size, 1);
});

test("media cache service enforces the byte budget by evicting oldest unpinned media", async () => {
    const { service } = createMediaCacheHarness(1);
    const first = "https://media.example/first.gif";
    const second = "https://media.example/second.gif";
    assert.equal((await service.put(first, new Blob(["a".repeat(700 * 1024)], { type: "image/gif" }))).ok, true);
    const result = await service.put(second, new Blob(["b".repeat(700 * 1024)], { type: "image/gif" }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.evicted, 1);
    assert.equal(await service.get(first), null);
    assert.notEqual(await service.get(second), null);
});

test("media cache service never evicts pinned media and rejects impossible budgets", async () => {
    const { service } = createMediaCacheHarness(1);
    const pinned = "https://media.example/pinned.gif";
    const incoming = "https://media.example/incoming.gif";
    const pinnedResult = await service.put(pinned, new Blob(["p".repeat(700 * 1024)], { type: "image/gif" }), { pinned: true });
    assert.equal(pinnedResult.ok, true);
    const result = await service.put(incoming, new Blob(["i".repeat(1200 * 1024)], { type: "image/gif" }));
    assert.deepEqual(result, { ok: false, reason: "budget-exceeded" });
    assert.notEqual(await service.get(pinned), null);
    assert.equal(await service.get(incoming), null);
});

test("media cache service rolls back a failed replacement and preserves the previous record", async () => {
    const values = new Map<string, unknown>();
    const blobs = new Map<string, Blob>();
    const src = "https://media.example/replace.gif";
    const key = hashMediaUrl(src);
    const mediaKey = VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key;
    const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + key;
    const original = new Blob(["original"], { type: "image/gif" });
    const originalMeta = { cachedAt: 1, size: original.size, mimeType: "image/gif", src };
    values.set(metadataKey, originalMeta);
    blobs.set(mediaKey, original);
    let reads = 0;
    const storage = {
        get: async <T>(k: string) => values.get(k) as T | undefined,
        set: async <T>(k: string, v: T) => { values.set(k, v); },
        delete: async (k: string) => { values.delete(k); },
        keys: async (prefix = "") => [...values.keys()].filter(k => k.startsWith(prefix))
    };
    const media = {
        get: async (k: string) => {
            reads++;
            if (reads === 2) return new Blob(["corrupt"], { type: "image/gif" });
            return blobs.get(k);
        },
        set: async (k: string, v: Blob) => { blobs.set(k, v); },
        delete: async (k: string) => { blobs.delete(k); }
    };
    const service = new VesperMediaCacheService({ storage, media, now: () => 99, budgetMiB: 10 });
    const result = await service.put(src, new Blob(["replacement"], { type: "image/gif" }));
    assert.deepEqual(result, { ok: false, reason: "write-failed", rollbackFailed: false });
    assert.equal(await blobs.get(mediaKey)?.text(), "original");
    assert.deepEqual(values.get(metadataKey), originalMeta);
});

test("media cache service clears only unpinned records and supports explicit removal", async () => {
    const { service } = createMediaCacheHarness();
    const ordinary = "https://media.example/ordinary.gif";
    const pinned = "https://media.example/kept.gif";
    await service.put(ordinary, new Blob(["ordinary"], { type: "image/gif" }));
    await service.put(pinned, new Blob(["pinned"], { type: "image/gif" }), { pinned: true });
    const cleared = await service.clearUnpinned();
    assert.deepEqual(cleared, { removed: 1, failed: 0 });
    assert.equal(await service.get(ordinary), null);
    assert.notEqual(await service.get(pinned), null);
    assert.equal(await service.removeBySrc(pinned), true);
    assert.equal((await service.list()).length, 0);
});

test("media cache service rejects non-http URLs, empty media, and oversized files", async () => {
    const { service } = createMediaCacheHarness();
    assert.deepEqual(await service.put("data:image/gif;base64,AQ==", new Blob(["x"])), { ok: false, reason: "invalid-url" });
    assert.deepEqual(await service.put("https://media.example/empty.gif", new Blob([])), { ok: false, reason: "invalid-media" });
    assert.deepEqual(await service.put("https://media.example/large.gif", new Blob([new Uint8Array(20 * 1024 * 1024 + 1)])), { ok: false, reason: "too-large" });
});

test("media cache service applies a newly lowered budget without touching pinned entries", async () => {
    const values = new Map<string, unknown>();
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    let budget = 10;
    const service = new VesperMediaCacheService({ storage, media, now: () => 100, get budgetMiB() { return budget; } });
    const first = "https://media.example/first-budget.gif";
    const pinned = "https://media.example/pinned-budget.gif";
    await service.put(first, new Blob(["a".repeat(700 * 1024)], { type: "image/gif" }));
    await service.put(pinned, new Blob(["p".repeat(700 * 1024)], { type: "image/gif" }), { pinned: true });
    budget = 0.5;
    const result = await service.applyBudget();
    assert.deepEqual(result, { removed: 1, failed: 0 });
    assert.equal(await service.get(first), null);
    assert.notEqual(await service.get(pinned), null);
});

test("media cache service updates LRU once per session", async () => {
    const values = new Map<string, unknown>();
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    let now = 100;
    const service = new VesperMediaCacheService({ storage, media, now: () => now, budgetMiB: 10 });
    const src = "https://media.example/touch.gif";
    const stored = await service.put(src, new Blob(["touch"], { type: "image/gif" }));
    assert.equal(stored.ok, true);
    const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + hashMediaUrl(src);
    now = 200;
    const firstRead = await service.get(src);
    assert.equal(firstRead?.metadata.cachedAt, 200);
    assert.equal((values.get(metadataKey) as { cachedAt: number }).cachedAt, 200);
    now = 300;
    const secondRead = await service.get(src);
    assert.equal(secondRead?.metadata.cachedAt, 200);
    assert.equal((values.get(metadataKey) as { cachedAt: number }).cachedAt, 200);
});

function createLibraryStorage(initial: Record<string, unknown> = {}) {
    const values = new Map<string, unknown>(Object.entries(initial));
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    return { storage, values };
}

function createLibraryService(storage: ReturnType<typeof createLibraryStorage>["storage"]) {
    let id = 0;
    return new VesperLibraryService({
        storage,
        createId: () => "generated-" + (++id),
        fallbackName: (_share, media) => "GIF " + media.split("/").pop(),
        now: () => 1234
    });
}

test("library service migrates v2 before v1 and preserves legacy share/media semantics", async () => {
    const { storage, values } = createLibraryStorage({
        [VESPER_STORAGE_KEYS.legacyLibraryV2]: {
            Favorites: [{ id: "old-id", src: "https://media.example/proxy.gif", originalSrc: "https://giphy.com/gifs/share", name: "Legacy", addedAt: 7 }]
        },
        [VESPER_STORAGE_KEYS.legacyLibraryV1]: { Older: ["https://media.example/older.gif"] }
    });
    const result = await createLibraryService(storage).load();
    assert.equal(result.source, "legacy-v2");
    assert.equal(result.loaded, true);
    assert.equal(result.migrated, true);
    assert.equal(result.persisted, true);
    assert.deepEqual(result.state.folders.Favorites, [{
        id: "old-id",
        shareSrc: "https://giphy.com/gifs/share",
        mediaSrc: "https://giphy.com/gifs/share",
        name: "Legacy",
        addedAt: 7
    }]);
    assert.equal(values.has(VESPER_STORAGE_KEYS.library), true);
    assert.equal(values.has(VESPER_STORAGE_KEYS.legacyLibraryV2), true);
});

test("library service migrates oldest URL arrays and preserves folder order", async () => {
    const { storage, values } = createLibraryStorage({
        [VESPER_STORAGE_KEYS.legacyLibraryV1]: {
            "Second": ["https://media.example/two.gif", "", 5],
            "First": ["https://media.example/one.gif"]
        },
        [VESPER_STORAGE_KEYS.folderOrder]: ["First", "First", "Missing", "Second"]
    });
    const result = await createLibraryService(storage).load();
    assert.equal(result.source, "legacy-v1");
    assert.deepEqual(result.state.order, ["First", "Second"]);
    assert.equal(result.state.folders.First[0].id, "generated-2");
    assert.equal(result.state.folders.First[0].addedAt, 1234);
    assert.equal(result.state.folders.Second.length, 1);
    assert.equal(result.persisted, true);
    assert.deepEqual(values.get(VESPER_STORAGE_KEYS.folderOrder), ["First", "Second"]);
});

test("library service honors an empty current record instead of falling back to legacy data", async () => {
    const { storage } = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: {},
        [VESPER_STORAGE_KEYS.legacyLibraryV2]: { Legacy: [{ id: "legacy", originalSrc: "https://media.example/legacy.gif" }] }
    });
    const result = await createLibraryService(storage).load();
    assert.equal(result.source, "defaults");
    assert.deepEqual(result.state.order, ["Favorites 1", "Favorites 2"]);
    assert.equal(result.state.folders.Legacy, undefined);
    assert.equal(result.persisted, true);
});

test("library service normalizes malformed entries and safely preserves special folder names", async () => {
    const current = Object.create(null) as Record<string, unknown>;
    current["__proto__"] = [{ id: "x", shareSrc: "https://giphy.com/gifs/x", mediaSrc: "https://media.example/x.gif", name: "X", addedAt: 1 }];
    current["constructor"] = [{ shareSrc: "https://giphy.com/gifs/y", name: "Y" }, null, { shareSrc: 7 }];
    current.Invalid = "not-an-array";
    const { storage } = createLibraryStorage({ [VESPER_STORAGE_KEYS.library]: current });
    const result = await createLibraryService(storage).load();
    assert.equal(result.source, "current");
    assert.deepEqual(result.state.order, ["__proto__", "constructor"]);
    assert.equal(result.state.folders["__proto__"][0].id, "x");
    assert.equal(result.state.folders["constructor"][0].id, "generated-1");
    assert.equal(result.state.folders["constructor"][0].addedAt, 1234);
});

test("library service does not overwrite data when initial storage reads fail", async () => {
    let writes = 0;
    const storage = {
        get: async <T>(_key: string): Promise<T | undefined> => { throw new Error("read failed"); },
        set: async <T>(_key: string, _value: T) => { writes++; },
        delete: async (_key: string) => {},
        keys: async (_prefix = "") => []
    };
    const result = await createLibraryService(storage).load();
    assert.equal(result.loaded, false);
    assert.equal(result.persisted, false);
    assert.equal(writes, 0);
});

test("library service rolls back a partially written folder/order save", async () => {
    const { values } = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: { Original: [] },
        [VESPER_STORAGE_KEYS.folderOrder]: ["Original"]
    });
    let failOrderWrite = true;
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => {
            if (key === VESPER_STORAGE_KEYS.folderOrder && failOrderWrite) {
                failOrderWrite = false;
                throw new Error("temporary storage failure");
            }
            values.set(key, value);
        },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const result = await createLibraryService(storage).save({
        folders: { Changed: [] },
        order: ["Changed"]
    });
    assert.deepEqual(result, { saved: false, rollbackFailed: false });
    assert.deepEqual(values.get(VESPER_STORAGE_KEYS.library), { Original: [] });
    assert.deepEqual(values.get(VESPER_STORAGE_KEYS.folderOrder), ["Original"]);
});

test("media cache service preserves an existing pinned entry when replacing its bytes", async () => {
    const { service } = createMediaCacheHarness();
    const src = "https://media.example/pinned-replacement.gif";
    const first = await service.put(src, new Blob(["original"], { type: "image/gif" }), { pinned: true });
    assert.equal(first.ok, true);
    const replacement = await service.put(src, new Blob(["replacement"], { type: "image/gif" }));
    assert.equal(replacement.ok, true);
    const loaded = await service.get(src);
    assert.equal(loaded?.metadata.pinned, true);
    assert.equal(await loaded?.blob.text(), "replacement");
});

test("media cache fetch adapter downloads, infers media metadata, and stores the original URL key", async () => {
    const harness = createMediaCacheHarness();
    let requested = "";
    let detected = false;
    const service = new VesperMediaCacheService({
        storage: harness.storage,
        media: harness.media,
        now: () => 88,
        http: {
            get: async (url, options) => {
                requested = url;
                assert.equal(options?.maxBytes, 20 * 1024 * 1024);
                assert.equal(options?.timeoutMs, 20_000);
                return { status: 200, contentType: "application/octet-stream", body: new Blob(["gif"]) };
            }
        },
        detectLoopsForever: (_blob, mimeType, src) => {
            detected = mimeType === "image/gif" && src === "https://media.example/download.gif";
            return true;
        }
    });
    const src = "https://media.example/download.gif";
    const result = await service.fetchAndPut(src);
    assert.equal(requested, src);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.metadata.mimeType, "image/gif");
    assert.equal(result.metadata.loopsForever, true);
    assert.equal(result.metadata.src, src);
    assert.equal(detected, true);
});

test("media cache fetch adapter refreshes a failed CDN URL once and keeps the original cache key", async () => {
    const harness = createMediaCacheHarness();
    const requests: string[] = [];
    const original = "https://cdn.discordapp.com/attachments/1/2/old.gif?ex=old";
    const refreshed = "https://cdn.discordapp.com/attachments/1/2/new.gif?ex=new";
    const service = new VesperMediaCacheService({
        storage: harness.storage,
        media: harness.media,
        now: () => 99,
        http: {
            get: async url => {
                requests.push(url);
                return requests.length === 1
                    ? { status: 403, contentType: null, body: new Blob([]) }
                    : { status: 200, contentType: "image/gif", body: new Blob(["fresh"], { type: "image/gif" }) };
            }
        },
        refreshUrl: async url => url === original ? refreshed : null
    });
    const result = await service.fetchAndPut(original);
    assert.equal(result.ok, true);
    assert.deepEqual(requests, [original, refreshed]);
    assert.notEqual(await service.get(original), null);
    assert.equal(await service.get(refreshed), null);
});

test("media cache fetch adapter rejects HTTP errors, HTML responses, and oversized bodies", async () => {
    const harness = createMediaCacheHarness();
    const service = new VesperMediaCacheService({
        storage: harness.storage,
        media: harness.media,
        now: () => 1,
        http: {
            get: async url => url.includes("missing")
                ? { status: 404, contentType: "text/html", body: new Blob(["missing"]) }
                : url.includes("html")
                    ? { status: 200, contentType: "text/html", body: new Blob(["<html>"]) }
                    : { status: 200, contentType: "image/gif", body: new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], { type: "image/gif" }) }
        }
    });
    assert.deepEqual(await service.fetchAndPut("https://media.example/missing.gif"), { ok: false, reason: "http-error", status: 404 });
    assert.deepEqual(await service.fetchAndPut("https://media.example/page.html"), { ok: false, reason: "invalid-media" });
    assert.deepEqual(await service.fetchAndPut("https://media.example/large.gif"), { ok: false, reason: "too-large" });
    assert.equal((await service.list()).length, 0);
});

test("backup service exports ordered folders through the streaming file adapter with embedded cached media", async () => {
    const existing = {
        Favorites: [{
            id: "gif-1",
            shareSrc: "https://giphy.com/gifs/one",
            mediaSrc: "https://media.example/one.gif",
            name: "One",
            addedAt: 1
        }]
    };
    const libraryStorage = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: existing,
        [VESPER_STORAGE_KEYS.folderOrder]: ["Favorites"]
    });
    const library = createLibraryService(libraryStorage.storage);
    const cacheHarness = createMediaCacheHarness();
    await cacheHarness.service.put("https://media.example/one.gif", new Blob(["gif"], { type: "image/gif" }));
    let exported = "";
    let exportedPath = "";
    const files = {
        selectFiles: async () => null,
        selectExportTarget: async () => ({ handle: {} }),
        writeExport: async () => { throw new Error("streaming export should be used"); },
        writeExportStream: async (_target: unknown, path: string, chunks: AsyncIterable<Uint8Array>) => {
            exportedPath = path;
            const decoder = new TextDecoder();
            for await (const chunk of chunks) exported += decoder.decode(chunk, { stream: true });
            exported += decoder.decode();
        },
        readImport: async function* () {}
    };
    const backup = new VesperBackupService({
        files, library, mediaCache: cacheHarness.service,
        createId: () => "unused",
        fallbackName: () => "fallback",
        now: () => 100
    });
    const result = await backup.export(true);
    assert.equal(result.saved, true);
    assert.equal(result.streamed, true);
    assert.equal(result.stats.embedded, 1);
    assert.equal(result.stats.linkOnly, 0);
    assert.equal(exportedPath, "Vespers-GIF-Folders-Backup.json");
    const parsed = JSON.parse(exported) as { folders: Record<string, Array<{ dataUrl?: string }>> };
    assert.equal(parsed.folders.Favorites[0].dataUrl, "data:image/gif;base64,Z2lm");
});

test("backup service imports streamed entries, skips duplicates, and pins embedded media", async () => {
    const existing = {
        Favorites: [{
            id: "existing",
            shareSrc: "https://giphy.com/gifs/existing",
            mediaSrc: "https://media.example/existing.gif",
            name: "Existing",
            addedAt: 1
        }]
    };
    const libraryStorage = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: existing,
        [VESPER_STORAGE_KEYS.folderOrder]: ["Favorites"]
    });
    const library = createLibraryService(libraryStorage.storage);
    const cacheHarness = createMediaCacheHarness();
    const json = JSON.stringify({
        type: "GifFoldersExport",
        version: 2,
        exportedAt: 10,
        folders: {
            Favorites: [
                { shareSrc: "https://giphy.com/gifs/existing", mediaSrc: "https://media.example/existing.gif", name: "Duplicate" },
                { shareSrc: "https://giphy.com/gifs/new", mediaSrc: "https://media.example/new.gif", name: "New", dataUrl: "data:image/gif;base64,AQID" }
            ],
            "New folder": []
        }
    });
    const files = {
        selectFiles: async () => ({ files: [] as File[] }),
        selectExportTarget: async () => null,
        writeExport: async () => {},
        readImport: async function* () { yield { name: "backup.json", data: new Blob([json], { type: "application/json" }) }; }
    };
    const backup = new VesperBackupService({
        files, library, mediaCache: cacheHarness.service,
        decodeDataUrl: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/gif" }),
        createId: () => "imported-id",
        fallbackName: () => "fallback",
        now: () => 99
    });
    const result = await backup.import();
    assert.equal(result.complete, true);
    assert.equal(result.filesRead, 1);
    assert.equal(result.foldersAdded, 1);
    assert.equal(result.imported, 1);
    assert.equal(result.skippedDuplicates, 1);
    assert.equal(result.cachedMedia, 1);
    assert.equal(result.skippedMedia, 0);
    const saved = libraryStorage.values.get(VESPER_STORAGE_KEYS.library) as Record<string, Array<{ id: string }>>;
    assert.equal(saved.Favorites.length, 2);
    assert.equal(saved["New folder"].length, 0);
    assert.equal((await cacheHarness.service.get("https://media.example/new.gif"))?.metadata.pinned, true);
});

test("backup service preserves accepted entries when a streamed import is truncated", async () => {
    const libraryStorage = createLibraryStorage();
    const library = createLibraryService(libraryStorage.storage);
    const malformed = '{"type":"GifFoldersExport","version":2,"folders":{"Partial":[{"shareSrc":"https://giphy.com/gifs/partial","mediaSrc":"https://media.example/partial.gif","name":"Partial"},';
    const files = {
        selectFiles: async () => ({ files: [] as File[] }),
        selectExportTarget: async () => null,
        writeExport: async () => {},
        readImport: async function* () { yield { name: "truncated.json", data: new Blob([malformed]) }; }
    };
    const backup = new VesperBackupService({
        files, library,
        createId: () => "partial-id",
        fallbackName: () => "fallback",
        now: () => 77
    });
    const result = await backup.import();
    assert.equal(result.complete, false);
    assert.equal(result.imported, 1);
    assert.equal(result.errors.length, 1);
    const saved = libraryStorage.values.get(VESPER_STORAGE_KEYS.library) as Record<string, Array<{ id: string }>>;
    assert.equal(saved.Partial[0].id, "partial-id");
});

test("GIPHY service obtains a customer ID, searches with the established filters, tracks, and sends share links", async () => {
    const values = new Map<string, unknown>();
    const calls: string[] = [];
    const sent: Array<{ channel: string; url: string }> = [];
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const gif = {
        id: "giphy-1",
        url: "https://giphy.com/gifs/cat",
        title: "Cat",
        images: { fixed_height: { url: "https://media.giphy.com/cat.gif" } },
        analytics: {
            onload: { url: "https://media.giphy.com/analytics/onload" },
            onsent: { url: "https://giphy.com/analytics/onsent" }
        }
    };
    const http = {
        get: async (url: string) => {
            calls.push(url);
            if (url.includes("/randomid?")) {
                return { status: 200, contentType: "application/json", body: new Blob([JSON.stringify({ data: { random_id: "customer-123" } })]) };
            }
            if (url.includes("/gifs/search?")) {
                return { status: 200, contentType: "application/json", body: new Blob([JSON.stringify({ data: [gif], pagination: { total_count: 42 } })]) };
            }
            return { status: 204, contentType: null, body: new Blob([]) };
        }
    };
    const discord = {
        getActiveChannelId: () => "channel-1",
        sendMediaLink: async (channel: string, url: string) => { sent.push({ channel, url }); }
    };
    const service = new VesperGiphyService({ http, storage, discord, now: () => 123 });
    const result = await service.search("api-key", "cats", 0, "pt");
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.totalCount, 42);
    assert.equal(result.value.items[0].id, "giphy-1");
    assert.equal(values.get(VESPER_STORAGE_KEYS.giphyCustomerId), "customer-123");
    const searchUrl = new URL(calls[1]);
    assert.equal(searchUrl.searchParams.get("q"), "cats");
    assert.equal(searchUrl.searchParams.get("limit"), "24");
    assert.equal(searchUrl.searchParams.get("rating"), "pg-13");
    assert.equal(searchUrl.searchParams.get("bundle"), "messaging_non_clips");
    assert.equal(searchUrl.searchParams.get("lang"), "pt");
    assert.equal(searchUrl.searchParams.get("customer_id"), "customer-123");
    assert.equal(await service.track(result.value.items[0], "onload"), true);
    const analyticsUrl = new URL(calls[2]);
    assert.equal(analyticsUrl.searchParams.get("customer_id"), "customer-123");
    assert.equal(analyticsUrl.searchParams.get("ts"), "123");
    const sentResult = await service.sendToChat(result.value.items[0]);
    assert.equal(sentResult.ok, true);
    assert.deepEqual(sent, [{ channel: "channel-1", url: "https://giphy.com/gifs/cat" }]);
    assert.equal(calls.length, 4);
});

test("GIPHY service reuses a stored customer ID and reports rate limits and rejected API keys", async () => {
    const values = new Map<string, unknown>([[VESPER_STORAGE_KEYS.giphyCustomerId, "stored-customer"]]);
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    let status = 429;
    let calls = 0;
    const service = new VesperGiphyService({
        storage,
        discord: { getActiveChannelId: () => null, sendMediaLink: async () => {} },
        now: () => 1,
        http: {
            get: async () => {
                calls++;
                return { status, contentType: "application/json", body: new Blob(["{}"]) };
            }
        }
    });
    const rateLimited = await service.search("api-key", "cat");
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) assert.equal(rateLimited.error.code, "rate-limit");
    status = 401;
    const rejected = await service.search("api-key", "cat");
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error.code, "invalid-api-key");
    assert.equal(calls, 2);
});

test("GIPHY service validates search terms and refuses unsafe share URLs or missing channels", async () => {
    let calls = 0;
    const service = new VesperGiphyService({
        storage: createLibraryStorage().storage,
        discord: { getActiveChannelId: () => null, sendMediaLink: async () => { calls++; } },
        now: () => 1,
        http: { get: async () => { calls++; return { status: 200, contentType: "application/json", body: new Blob(["{}"]) }; } }
    });
    const tooLong = await service.search("key", "x".repeat(51));
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) assert.equal(tooLong.error.code, "query-too-long");
    const invalid = await service.sendToChat({ id: "x", url: "https://evil.example/gif" });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "invalid-share-url");
    const missing = await service.sendToChat({ id: "x", url: "https://giphy.com/gifs/x" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "missing-channel");
    assert.equal(calls, 0);
});

test("Vesper settings normalization validates every persisted option and clamps tile size", () => {
    assert.deepEqual(normalizeVesperSettings(null), { ...DEFAULT_VESPER_SETTINGS });
    const settings = normalizeVesperSettings({
        language: "pt",
        chatBarIcon: "folder",
        enableCache: false,
        instantSendModifier: "alt",
        gridColumns: "6",
        freeResize: true,
        freeResizeTileMin: 999,
        enableUiAnimations: false,
        pauseGifPreviews: true,
        giphyApiKey: "  custom-key  ",
        maxCacheSize: "unlimited"
    });
    assert.deepEqual(settings, {
        language: "pt",
        chatBarIcon: "folder",
        enableCache: false,
        instantSendModifier: "alt",
        gridColumns: "6",
        freeResize: true,
        freeResizeTileMin: 200,
        enableUiAnimations: false,
        pauseGifPreviews: true,
        giphyApiKey: "custom-key",
        maxCacheSize: "unlimited"
    });
    assert.equal(normalizeVesperSettings({ language: "xx", gridColumns: "99", maxCacheSize: "bad" }).language, "en");
    assert.equal(normalizeVesperSettings({ language: "xx", gridColumns: "99", maxCacheSize: "bad" }).gridColumns, "3");
    assert.equal(normalizeVesperSettings({ language: "xx", gridColumns: "99", maxCacheSize: "bad" }).maxCacheSize, "2048");
});

test("Vesper runtime wires lifecycle, shortcut, library saves, media cache, GIPHY, chat sending, and cleanup", async () => {
    const values = new Map<string, unknown>();
    const mediaValues = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    let settingsValue: VesperSettings = { ...DEFAULT_VESPER_SETTINGS, giphyApiKey: "runtime-key" };
    const listeners = new Set<(settings: VesperSettings) => void>();
    const settings = {
        read: () => settingsValue,
        subscribe: (listener: (settings: VesperSettings) => void) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        update: async (patch: Partial<VesperSettings>) => {
            settingsValue = { ...settingsValue, ...patch };
            for (const listener of listeners) listener(settingsValue);
        }
    };
    const shortcut: { current?: () => void } = {};
    let shortcutRemoved = 0;
    let opened = 0;
    let closed = 0;
    const notices: string[] = [];
    const sent: Array<{ channel: string; url: string }> = [];
    const http = {
        get: async (url: string) => {
            if (url.includes("/randomid?")) {
                return { status: 200, contentType: "application/json", body: new Blob([JSON.stringify({ data: { random_id: "runtime-customer" } })]) };
            }
            if (url.includes("/gifs/search?") || url.includes("/gifs/trending?")) {
                return { status: 200, contentType: "application/json", body: new Blob([JSON.stringify({ data: [{ id: "runtime-gif", url: "https://giphy.com/gifs/runtime" }], pagination: { total_count: 1 } })]) };
            }
            return { status: 200, contentType: "image/gif", body: new Blob(["cached-gif"], { type: "image/gif" }) };
        }
    };
    const host = {
        storage,
        media,
        files: {
            selectFiles: async () => null,
            selectExportTarget: async () => null,
            writeExport: async () => {},
            readImport: async function* () {}
        },
        http,
        discord: {
            getActiveChannelId: () => "runtime-channel",
            sendMediaLink: async (channelId: string, shareUrl: string) => { sent.push({ channel: channelId, url: shareUrl }); }
        },
        messages: { registerMessageContextMenu: () => () => {} },
        ui: {
            openManager: () => { opened++; },
            closeManager: () => { closed++; },
            notify: (message: string) => { notices.push(message); },
            confirm: async () => true,
            registerShortcut: (key: string, callback: () => void) => {
                assert.equal(key, "Alt+G");
                shortcut.current = callback;
                return () => { shortcutRemoved++; shortcut.current = undefined; };
            }
        },
        settings
    };
    const runtime = new VesperRuntime({
        host,
        createId: () => "runtime-entry",
        fallbackName: () => "fallback",
        now: () => 100
    });
    const started = await runtime.start();
    assert.equal(started.started, true);
    assert.deepEqual(started.library?.order, ["Favorites 1", "Favorites 2"]);
    assert.equal(typeof shortcut.current, "function");
    shortcut.current?.();
    assert.equal(opened, 1);

    const saved = await runtime.saveGif("Favorites 1", {
        shareSrc: "https://giphy.com/gifs/runtime",
        mediaSrc: "https://media.example/runtime.gif",
        name: "Runtime GIF"
    });
    assert.equal(saved.saved, true);
    if (saved.saved) assert.equal(saved.cacheAttempted, true);
    const cached = await runtime.cacheMedia("https://media.example/runtime.gif");
    assert.equal(cached.ok, true);
    assert.notEqual(await runtime.mediaCache.get("https://media.example/runtime.gif"), null);

    const search = await runtime.searchGiphy("runtime");
    assert.equal(search.ok, true);
    const sentResult = await runtime.sendGif("https://giphy.com/gifs/runtime");
    assert.equal(sentResult, true);
    assert.deepEqual(sent, [{ channel: "runtime-channel", url: "https://giphy.com/gifs/runtime" }]);

    await runtime.updateSettings({ pauseGifPreviews: true });
    assert.equal(runtime.snapshot().settings.pauseGifPreviews, true);
    assert.equal(await runtime.removeGif("Favorites 1", "runtime-entry"), true);
    assert.equal(await runtime.mediaCache.get("https://media.example/runtime.gif"), null);

    runtime.stop();
    assert.equal(runtime.snapshot().started, false);
    assert.equal(runtime.snapshot().library, null);
    assert.equal(shortcutRemoved, 1);
    assert.equal(closed, 1);
    assert.equal(await runtime.sendGif("https://giphy.com/gifs/runtime"), false);
    assert.equal(notices.length, 0);
});

test("legacy cache migration service discovers and migrates v1 metadata/blob pairs from storage", async () => {
    const src = "https://media.example/indexed-old.gif";
    const oldKey = hashLegacyMediaUrl(src);
    const metadataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + oldKey;
    const dataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + oldKey;
    const values = new Map<string, unknown>([
        [metadataKey, { cachedAt: 42, mimeType: "image/gif", loopsForever: false }],
        [dataKey, new Blob(["legacy-indexed"], { type: "image/gif" })]
    ]);
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    const result = await runVesperLegacyCacheMigrations({
        storage, media,
        folders: { Favorites: [{ id: "x", shareSrc: src, mediaSrc: src, name: "Old", addedAt: 1 }] },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true,
        decodeDataUrl: () => { throw new Error("not needed for v1"); }
    });
    assert.equal(result.indexMigration?.migrated, 1);
    assert.equal(result.indexMigration?.writeFailed, false);
    assert.equal(values.has(metadataKey), false);
    assert.equal(values.has(dataKey), false);
    const currentKey = hashMediaUrl(src);
    assert.equal((await media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + currentKey))?.size, 14);
    const currentMetadata = values.get(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + currentKey) as { cachedAt: number; loopsForever: boolean };
    assert.equal(currentMetadata.cachedAt, 42);
    assert.equal(currentMetadata.loopsForever, false);
});

test("legacy cache migration service converts the oldest monolithic record after indexed records", async () => {
    const src = "https://media.example/monolithic-old.gif";
    const oldKey = hashLegacyMediaUrl(src);
    const legacyBlobKey = VESPER_STORAGE_KEYS.mediaCacheLegacyBlob;
    const values = new Map<string, unknown>([[legacyBlobKey, {
        [oldKey]: { dataUrl: "data:image/gif;base64,AQID", cachedAt: 8, loopsForever: true }
    }]]);
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    const result = await runVesperLegacyCacheMigrations({
        storage, media,
        folders: { Favorites: [{ id: "x", shareSrc: src, mediaSrc: src, name: "Old", addedAt: 1 }] },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true,
        decodeDataUrl: () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/gif" })
    });
    assert.equal(result.monolithicMigration?.migrated, 1);
    assert.equal(result.monolithicMigration?.writeFailed, false);
    assert.equal(values.has(legacyBlobKey), false);
    const currentKey = hashMediaUrl(src);
    const metadata = values.get(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + currentKey) as { cachedAt: number; loopsForever: boolean };
    assert.equal(metadata.cachedAt, 8);
    assert.equal(metadata.loopsForever, true);
    assert.equal((await media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + currentKey))?.size, 3);
});

test("legacy cache migration service stops after indexed write failure and retains old records", async () => {
    const src = "https://media.example/write-failure.gif";
    const oldKey = hashLegacyMediaUrl(src);
    const metadataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + oldKey;
    const dataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + oldKey;
    const values = new Map<string, unknown>([
        [metadataKey, { cachedAt: 1, mimeType: "image/gif" }],
        [dataKey, new Blob(["old"], { type: "image/gif" })],
        [VESPER_STORAGE_KEYS.mediaCacheLegacyBlob, { another: { dataUrl: "data:image/gif;base64,AQ==" } }]
    ]);
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => {
            if (key.startsWith(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix)) throw new Error("quota");
            values.set(key, value);
        },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    const result = await runVesperLegacyCacheMigrations({
        storage, media,
        folders: { Favorites: [{ id: "x", shareSrc: src, mediaSrc: src, name: "Old", addedAt: 1 }] },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true,
        decodeDataUrl: () => new Blob(["unused"])
    });
    assert.equal(result.indexMigration?.writeFailed, true);
    assert.equal(result.skipped, true);
    assert.equal(values.has(metadataKey), true);
    assert.equal(values.has(dataKey), true);
    assert.equal(values.has(VESPER_STORAGE_KEYS.mediaCacheLegacyBlob), true);
    assert.equal(result.monolithicMigration, null);
});

test("legacy cache migration service does not discard source data for metadata-only current records", async () => {
    const src = "https://media.example/partial-current.gif";
    const oldKey = hashLegacyMediaUrl(src);
    const legacyMetadataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + oldKey;
    const legacyDataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + oldKey;
    const currentKey = hashMediaUrl(src);
    const currentMetadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + currentKey;
    const values = new Map<string, unknown>([
        [legacyMetadataKey, { cachedAt: 1, mimeType: "image/gif" }],
        [legacyDataKey, new Blob(["legacy"], { type: "image/gif" })],
        [currentMetadataKey, { cachedAt: 2, size: 6, mimeType: "image/gif", src }]
    ]);
    const blobs = new Map<string, Blob>();
    const storage = {
        get: async <T>(key: string) => values.get(key) as T | undefined,
        set: async <T>(key: string, value: T) => { values.set(key, value); },
        delete: async (key: string) => { values.delete(key); },
        keys: async (prefix = "") => [...values.keys()].filter(key => key.startsWith(prefix))
    };
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    const result = await runVesperLegacyCacheMigrations({
        storage, media,
        folders: { Favorites: [{ id: "x", shareSrc: src, mediaSrc: src, name: "Old", addedAt: 1 }] },
        now: () => 100, isRunCurrent: () => true, isLibraryLoaded: () => true,
        decodeDataUrl: () => new Blob(["unused"])
    });
    assert.equal(result.indexMigration?.writeFailed, true);
    assert.equal(values.has(legacyMetadataKey), true);
    assert.equal(values.has(legacyDataKey), true);
    assert.equal(values.has(currentMetadataKey), true);
});

test("manager controller exposes a live view model and performs folder, selection, move, and delete actions", async () => {
    const initial = {
        A: [
            { id: "a1", shareSrc: "https://giphy.com/gifs/a1", mediaSrc: "https://media.example/a1.gif", name: "Alpha", addedAt: 1 },
            { id: "a2", shareSrc: "https://giphy.com/gifs/a2", mediaSrc: "https://media.example/a2.gif", name: "Beta", addedAt: 2 }
        ],
        B: []
    };
    const libraryStorage = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: initial,
        [VESPER_STORAGE_KEYS.folderOrder]: ["A", "B"]
    });
    const mediaValues = new Map<string, Blob>();
    const media = {
        get: async (key: string) => mediaValues.get(key),
        set: async (key: string, blob: Blob) => { mediaValues.set(key, blob); },
        delete: async (key: string) => { mediaValues.delete(key); }
    };
    let mounted: { getSnapshot(): { activeFolder: string | null }; dispatch(action: unknown): Promise<boolean> } | null = null;
    const settingsValue: VesperSettings = { ...DEFAULT_VESPER_SETTINGS };
    const listeners = new Set<(settings: VesperSettings) => void>();
    const host = {
        storage: libraryStorage.storage,
        media,
        files: {
            selectFiles: async () => null,
            selectExportTarget: async () => null,
            writeExport: async () => {},
            readImport: async function* () {}
        },
        http: { get: async () => ({ status: 200, contentType: "image/gif", body: new Blob(["gif"]) }) },
        discord: { getActiveChannelId: () => "channel", sendMediaLink: async () => {} },
        messages: { registerMessageContextMenu: () => () => {} },
        ui: {
            openManager: (controller: typeof mounted extends infer _T ? any : never) => { mounted = controller; },
            closeManager: () => {},
            notify: () => {},
            confirm: async () => true,
            registerShortcut: () => () => {}
        },
        settings: {
            read: () => settingsValue,
            subscribe: (listener: (settings: VesperSettings) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
            update: async () => {}
        }
    };
    const runtime = new VesperRuntime({
        host,
        createId: () => "new-id",
        fallbackName: () => "fallback",
        now: () => 10
    });
    await runtime.start();
    assert.equal(runtime.openManager(), true);
    assert.notEqual(mounted, null);
    const controller = runtime.manager;
    const snapshots: string[] = [];
    const unsubscribe = controller.subscribe(snapshot => snapshots.push(snapshot.activeFolder ?? "none"));
    assert.equal(controller.getSnapshot().activeFolder, "A");
    assert.equal(await controller.dispatch({ type: "set-search", query: "alpha" }), true);
    assert.deepEqual(controller.getSnapshot().visibleEntries.map(entry => entry.id), ["a1"]);
    assert.equal(await controller.dispatch({ type: "set-search", query: "" }), true);
    assert.equal(await controller.dispatch({ type: "toggle-selection", id: "a1" }), true);
    assert.equal(await controller.dispatch({ type: "toggle-selection", id: "a2" }), true);
    assert.equal(await controller.dispatch({ type: "move-selected", folder: "B" }), true);
    assert.equal(runtime.snapshot().library?.folders.A.length, 0);
    assert.equal(runtime.snapshot().library?.folders.B.length, 2);
    assert.equal(await controller.dispatch({ type: "set-active-folder", folder: "B" }), true);
    assert.equal(await controller.dispatch({ type: "toggle-selection", id: "a1" }), true);
    assert.equal(await controller.dispatch({ type: "delete-selected" }), true);
    assert.equal(runtime.snapshot().library?.folders.B.length, 1);
    assert.equal(await controller.dispatch({ type: "rename-folder", folder: "B", newName: "Renamed" }), true);
    assert.equal(controller.getSnapshot().activeFolder, "Renamed");
    assert.equal(await controller.dispatch({ type: "create-folder", name: "C" }), true);
    assert.equal(controller.getSnapshot().activeFolder, "C");
    assert.equal(snapshots.includes("Renamed"), true);
    unsubscribe();
    runtime.stop();
    assert.equal(await controller.dispatch({ type: "create-folder", name: "After stop" }), false);
});

test("runtime registers message and chat-bar hooks, saves message GIFs, and imports native favorites partially", async () => {
    const initial = {
        Favorites: [{
            id: "already",
            shareSrc: "https://giphy.com/gifs/already",
            mediaSrc: "https://media.example/already.gif",
            name: "Already",
            addedAt: 1
        }]
    };
    const libraryStorage = createLibraryStorage({
        [VESPER_STORAGE_KEYS.library]: initial,
        [VESPER_STORAGE_KEYS.folderOrder]: ["Favorites"]
    });
    const blobs = new Map<string, Blob>();
    const media = {
        get: async (key: string) => blobs.get(key),
        set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
        delete: async (key: string) => { blobs.delete(key); }
    };
    let messageHandler: ((context: { messageId: string; channelId: string; shareUrl: string; mediaUrl: string; displayName?: string }) => void) | null = null;
    let messageDisposals = 0;
    let chatBarDisposals = 0;
    const chatIcons: string[] = [];
    let settingsValue: VesperSettings = { ...DEFAULT_VESPER_SETTINGS };
    const settingsListeners = new Set<(value: VesperSettings) => void>();
    const host = {
        storage: libraryStorage.storage,
        media,
        files: {
            selectFiles: async () => null,
            selectExportTarget: async () => null,
            writeExport: async () => {},
            readImport: async function* () {}
        },
        http: { get: async () => ({ status: 200, contentType: "image/gif", body: new Blob(["gif"], { type: "image/gif" }) }) },
        discord: { getActiveChannelId: () => "channel", sendMediaLink: async () => {} },
        messages: {
            registerMessageContextMenu: (handler: typeof messageHandler extends infer _T ? any : never) => {
                messageHandler = handler;
                return () => { messageDisposals++; messageHandler = null; };
            },
            async *readNativeFavorites() {
                yield { messageId: "1", channelId: "c", shareUrl: "https://giphy.com/gifs/already", mediaUrl: "https://media.example/already.gif" };
                yield { messageId: "2", channelId: "c", shareUrl: "https://giphy.com/gifs/imported", mediaUrl: "https://media.example/imported.gif", displayName: "Imported" };
                yield { messageId: "3", channelId: "c", shareUrl: "not-a-url", mediaUrl: "https://media.example/bad.gif" };
                throw new Error("interrupted native favorites read");
            }
        },
        ui: {
            openManager: () => {},
            closeManager: () => {},
            notify: () => {},
            confirm: async () => true,
            registerShortcut: () => () => {},
            registerChatBarButton: (_callback: () => void, icon: "gorilla" | "folder" | "gif") => {
                chatIcons.push(icon);
                return () => { chatBarDisposals++; };
            }
        },
        settings: {
            read: () => settingsValue,
            subscribe: (listener: (value: VesperSettings) => void) => { settingsListeners.add(listener); return () => { settingsListeners.delete(listener); }; },
            update: async (patch: Partial<VesperSettings>) => {
                settingsValue = { ...settingsValue, ...patch };
                for (const listener of settingsListeners) listener(settingsValue);
            }
        }
    };
    const runtime = new VesperRuntime({
        host,
        createId: (() => { let id = 0; return () => "favorite-" + (++id); })(),
        fallbackName: () => "GIF",
        now: () => 10
    });
    await runtime.start();
    assert.equal(runtime.manager.getSnapshot().nativeFavoritesAvailable, true);
    assert.equal(typeof messageHandler, "function");
    assert.deepEqual(chatIcons, ["gorilla"]);

    const messageSave = await runtime.saveMessageToFolder({
        messageId: "message-1",
        channelId: "channel-1",
        shareUrl: "https://giphy.com/gifs/context",
        mediaUrl: "https://media.example/context.gif",
        displayName: "Context GIF"
    }, "Favorites");
    assert.equal(messageSave.saved, true);

    const imported = await runtime.importNativeFavorites("Favorites");
    assert.equal(imported.available, true);
    assert.equal(imported.complete, false);
    assert.equal(imported.imported, 1);
    assert.equal(imported.skipped, 2);
    assert.equal(imported.failed, 1);
    assert.equal(runtime.snapshot().library?.folders.Favorites.length, 3);

    await runtime.updateSettings({ chatBarIcon: "folder" });
    assert.deepEqual(chatIcons, ["gorilla", "folder"]);
    assert.equal(chatBarDisposals, 1);
    runtime.stop();
    assert.equal(messageDisposals, 1);
    assert.equal(chatBarDisposals, 2);
});
