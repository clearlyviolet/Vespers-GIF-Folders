/**
 * Incremental JSON value reader for large backup files.
 *
 * The reader retains only the current chunk plus the value being assembled.
 * Callers should read individual entries rather than entire folder arrays to
 * keep peak memory bounded. JSON grammar validation remains the responsibility
 * of JSON.parse on each returned raw value.
 */
export class JsonStreamReader {
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
    private readonly decoder = new TextDecoder();
    private buffer = "";
    private offset = 0;
    private finished = false;

    constructor(stream: ReadableStream<Uint8Array>) {
        this.reader = stream.getReader();
    }

    private async fill(): Promise<boolean> {
        while (this.offset >= this.buffer.length && !this.finished) {
            const { value, done } = await this.reader.read();
            this.buffer = this.decoder.decode(value, { stream: !done });
            this.offset = 0;
            this.finished = done;
        }
        return this.offset < this.buffer.length;
    }

    private async skipWhitespace(): Promise<void> {
        while (await this.fill()) {
            if (!/\s/.test(this.buffer[this.offset])) return;
            this.offset++;
        }
    }

    async peek(): Promise<string> {
        await this.skipWhitespace();
        return await this.fill() ? this.buffer[this.offset] : "";
    }

    async expect(expected: string): Promise<void> {
        if (expected.length !== 1) throw new Error("Expected token must be one character");
        const actual = await this.peek();
        if (actual !== expected) {
            throw new Error("Expected " + expected + " but found " + (actual || "end of file"));
        }
        this.offset++;
    }

    async readValueRaw(): Promise<string> {
        await this.skipWhitespace();
        if (!(await this.fill())) throw new Error("Unexpected end of JSON file");

        const first = this.buffer[this.offset];
        if (first === '"') return this.readStringRaw();
        if (first === "{" || first === "[") return this.readCompositeRaw();
        return this.readPrimitiveRaw();
    }

    private async readStringRaw(): Promise<string> {
        const parts = ['"'];
        this.offset++;
        let escaped = false;

        while (await this.fill()) {
            const start = this.offset;
            let i = start;
            while (i < this.buffer.length) {
                const character = this.buffer[i];
                if (escaped) escaped = false;
                else if (character === "\\") escaped = true;
                else if (character === '"') {
                    parts.push(this.buffer.slice(start, i + 1));
                    this.offset = i + 1;
                    return parts.join("");
                }
                i++;
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }
        throw new Error("Unterminated JSON string");
    }

    private async readCompositeRaw(): Promise<string> {
        const parts: string[] = [];
        const stack: string[] = [];
        let inString = false;
        let escaped = false;

        while (await this.fill()) {
            const start = this.offset;
            let i = start;
            while (i < this.buffer.length) {
                const character = this.buffer[i];
                if (inString) {
                    if (escaped) escaped = false;
                    else if (character === "\\") escaped = true;
                    else if (character === '"') inString = false;
                } else if (character === '"') {
                    inString = true;
                } else if (character === "{") {
                    stack.push("}");
                } else if (character === "[") {
                    stack.push("]");
                } else if (character === "}" || character === "]") {
                    if (stack.pop() !== character) throw new Error("Mismatched JSON brackets");
                    if (stack.length === 0) {
                        parts.push(this.buffer.slice(start, i + 1));
                        this.offset = i + 1;
                        return parts.join("");
                    }
                }
                i++;
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }
        throw new Error("Unterminated JSON object or array");
    }

    private async readPrimitiveRaw(): Promise<string> {
        const parts: string[] = [];
        while (await this.fill()) {
            const start = this.offset;
            let i = start;
            while (i < this.buffer.length) {
                const character = this.buffer[i];
                if (character === "," || character === "]" || character === "}" ||
                    character === " " || character === "\t" || character === "\r" || character === "\n") {
                    break;
                }
                i++;
            }
            if (i < this.buffer.length) {
                parts.push(this.buffer.slice(start, i));
                this.offset = i;
                const raw = parts.join("");
                if (!raw) throw new Error("Expected JSON value");
                return raw;
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }

        const raw = parts.join("");
        if (!raw) throw new Error("Expected JSON value");
        return raw;
    }

    async cancel(): Promise<void> {
        try {
            await this.reader.cancel();
        } catch {
            // The stream may already have completed or errored.
        }
    }
}
