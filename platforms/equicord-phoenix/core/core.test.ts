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
    const reader = new JsonStreamReader(byteChunkStream('  {"text":"Violet 🌙 \\"quoted\\"","items":[1,true,null,{"x":"ç"}]}  ', 1));
    await reader.expect("{");
    assert.equal(JSON.parse(await reader.readValueRaw()), "text");
    await reader.expect(":");
    assert.equal(JSON.parse(await reader.readValueRaw()), 'Violet 🌙 "quoted"');
    await reader.expect(",");
    assert.equal(JSON.parse(await reader.readValueRaw()), "items");
    await reader.expect(":");
    assert.deepEqual(JSON.parse(await reader.readValueRaw()), [1, true, null, { x: "ç" }]);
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
