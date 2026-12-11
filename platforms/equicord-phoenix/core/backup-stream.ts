import { JsonStreamReader } from "./json-stream";

export interface VesperBackupStreamHandlers {
    /** Called when a folder has an array value and is ready to receive entries. */
    onFolder?: (name: string) => void | Promise<void>;
    /** Called once per parsed entry. The host decides how to normalize and persist it. */
    onEntry: (folderName: string, entry: unknown) => void | Promise<void>;
}

export interface VesperBackupStreamResult {
    folderCount: number;
    entryCount: number;
}

/**
 * Reads the existing Vesper JSON backup envelope incrementally.
 *
 * Unknown root properties and non-array folder values are skipped for legacy
 * compatibility. Entries are delivered one at a time so the host can normalize,
 * deduplicate, and persist without materializing a complete backup in memory.
 * A callback may have observed earlier entries if a later part of the file fails.
 */
export async function readVesperBackupStream(
    stream: ReadableStream<Uint8Array>,
    handlers: VesperBackupStreamHandlers
): Promise<VesperBackupStreamResult> {
    const reader = new JsonStreamReader(stream);
    let foundFolders = false;
    let folderCount = 0;
    let entryCount = 0;

    try {
        await reader.expect("{");
        let firstProperty = true;

        while (await reader.peek() !== "}") {
            if (!firstProperty) await reader.expect(",");
            firstProperty = false;

            const property = JSON.parse(await reader.readValueRaw()) as unknown;
            if (typeof property !== "string") throw new Error("Invalid export property name");
            await reader.expect(":");

            if (property !== "folders") {
                await reader.readValueRaw();
                continue;
            }
            if (foundFolders) throw new Error("Duplicate folders property");
            foundFolders = true;

            await reader.expect("{");
            let firstFolder = true;
            while (await reader.peek() !== "}") {
                if (!firstFolder) await reader.expect(",");
                firstFolder = false;

                const name = JSON.parse(await reader.readValueRaw()) as unknown;
                if (typeof name !== "string") throw new Error("Invalid folder name");
                await reader.expect(":");

                if (await reader.peek() !== "[") {
                    await reader.readValueRaw();
                    continue;
                }

                await reader.expect("[");
                folderCount++;
                await handlers.onFolder?.(name);

                let firstEntry = true;
                while (await reader.peek() !== "]") {
                    if (!firstEntry) await reader.expect(",");
                    firstEntry = false;

                    const entry = JSON.parse(await reader.readValueRaw()) as unknown;
                    await handlers.onEntry(name, entry);
                    entryCount++;
                }
                await reader.expect("]");
            }
            await reader.expect("}");
        }

        await reader.expect("}");
        if (await reader.peek() !== "") throw new Error("Unexpected content after JSON export");
        if (!foundFolders) throw new Error("Missing folders property");

        return { folderCount, entryCount };
    } finally {
        await reader.cancel();
    }
}
