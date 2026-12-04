/**
 * Incremental parser for Server-Sent Events as used by streaming
 * /chat/completions. Network chunks can split anywhere (even inside a
 * multi-byte character or a line), so input is buffered until a full event
 * (terminated by a blank line) is available.
 */
export class SseParser {
  private buffer = '';
  private dataLines: string[] = [];

  /** Feed a decoded text chunk; returns the `data` payloads of completed events. */
  push(chunk: string): string[] {
    this.buffer += chunk;
    const out: string[] = [];
    let nl: number;
    while ((nl = this.buffer.search(/\r\n|\r|\n/)) >= 0) {
      const line = this.buffer.slice(0, nl);
      const sepLen = this.buffer.startsWith('\r\n', nl) ? 2 : 1;
      // A lone trailing "\r" might be the first half of "\r\n"; wait for more input.
      if (this.buffer[nl] === '\r' && sepLen === 1 && nl === this.buffer.length - 1) break;
      this.buffer = this.buffer.slice(nl + sepLen);
      this.handleLine(line, out);
    }
    // Guard against a server that never sends newlines.
    if (this.buffer.length > 1_000_000) throw new Error('Stream line too long');
    return out;
  }

  /** Flush at end of stream (servers sometimes omit the final blank line). */
  end(): string[] {
    const out: string[] = [];
    if (this.buffer) this.handleLine(this.buffer, out);
    this.buffer = '';
    if (this.dataLines.length) out.push(this.dataLines.join('\n'));
    this.dataLines = [];
    return out;
  }

  private handleLine(line: string, out: string[]): void {
    if (line === '') {
      if (this.dataLines.length) out.push(this.dataLines.join('\n'));
      this.dataLines = [];
      return;
    }
    if (line.startsWith(':')) return; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.dataLines.push(value);
  }
}
